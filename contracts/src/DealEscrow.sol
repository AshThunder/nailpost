// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// TapeOut interfaces (X Layer mainnet, chain 196). Read from live contracts, see README.
interface ITransistors {
    function mint(uint256 id, uint256 amount) external payable;
    function mintPrice() external view returns (uint256);
    function protocolFee() external view returns (uint256);
    function balanceOf(address owner, uint256 id) external view returns (uint256);
}

interface ICircuits {
    function tapeout(bytes calldata netlist, uint32 nIn, uint32 nOut) external payable returns (uint256 id);
    function TAPEOUT_FEE() external view returns (uint256);
    function ownerOf(uint256 id) external view returns (address);
}

interface IOpener {
    function open(address circuits, uint256 id) external payable;
    function accountOf(address circuits, uint256 id) external view returns (address);
    function FEE() external view returns (uint256);
}

/// ERC-6551 container bound to a TapeOut circuit. Each execute charges a protocol fee in OKB.
interface IContainer {
    function execute(address to, uint256 value, bytes calldata data, uint8 operation) external payable returns (bytes memory);
}

interface ISiteRegistry {
    function putFile(address container, string calldata path, string calldata contentType, bytes32 sha256Hash, bytes calldata data) external;
}

/// @title Nailpost DealEscrow
/// @notice Escrow for paid promo posts on X. Every deal tapes out its own TapeOut circuit and opens its
/// ERC-6551 container; the deal's stablecoins sit in that container until a verifier attestation
/// releases them to the KOL or refunds the project. This contract holds every deal circuit, so it is
/// the only party that can move a container's funds.
contract DealEscrow is EIP712, ReentrancyGuard, Pausable, Ownable {
    using SafeERC20 for IERC20;
    using Strings for uint256;
    using Strings for address;

    enum Status { None, Funded, Live, Paid, Refunded }
    enum Verdict { None, PostOk, HoldOk, Fail }

    struct Terms {
        address kol;
        address token;
        uint256 amount;
        uint64 notBefore;   // earliest accepted post time (unix seconds)
        uint64 postBy;      // post must be verified by this time
        uint32 holdSecs;    // how long the post must stay up after verification
        string handle;      // KOL X handle, lowercase, no @
        string link;        // required link substring, may be empty
        string tag;         // required @mention or #tag, may be empty
        string text;        // required text, may be empty
    }

    struct Deal {
        address funder;
        address container;
        uint256 circuitId;
        uint64 createdAt;
        uint64 holdEnds;
        uint64 postId;
        Status status;
        Terms terms;
    }

    bytes32 public constant ATTESTATION_TYPEHASH =
        keccak256("Attestation(uint256 dealId,uint64 postId,uint8 verdict,uint64 checkedAt)");
    /// One NAND gate: out = NOT in. The smallest circuit TapeOut accepts.
    bytes public constant NETLIST = hex"00000002000002";
    uint64 public constant POST_GRACE = 1 days;
    uint64 public constant CLAIM_GRACE = 3 days;
    uint256 public constant RECEIPT_GAS = 450_000;
    uint16 public constant MAX_BPS = 1000;

    ITransistors public immutable transistors;
    ICircuits public immutable circuits;
    IOpener public immutable opener;
    ISiteRegistry public immutable registry;
    uint256 public immutable processorNumber;

    address public verifier;
    address public feeRecipient;
    uint16 public platformBps;
    uint256 public setupMargin;
    uint256 public releaseFee;
    uint256 public reservedOkb;
    uint256 public dealCount;

    mapping(uint256 => Deal) private _deals;
    mapping(address => bool) public tokenAllowed;

    event DealCreated(uint256 indexed dealId, address indexed funder, address indexed kol, address token, uint256 amount, uint256 circuitId, address container);
    event PostAccepted(uint256 indexed dealId, uint64 postId, uint64 holdEnds);
    event Paid(uint256 indexed dealId, address indexed kol, uint256 net, uint256 fee);
    event Refunded(uint256 indexed dealId, address indexed funder, uint256 amount, uint8 reason);
    event ReceiptWritten(uint256 indexed dealId, address container, bool ok);
    event ConfigChanged();

    error BadStatus();
    error BadSignature();
    error BadTerms();
    error TooEarly();
    error TooLate();
    error NotKol();
    error LowGas();
    error FeeTooLow(uint256 sent, uint256 required);

    constructor(
        address transistors_, address circuits_, address opener_, address registry_, uint256 processorNumber_,
        address verifier_, address feeRecipient_, uint16 platformBps_, uint256 setupMargin_, uint256 releaseFee_
    ) EIP712("Nailpost", "1") Ownable(msg.sender) {
        transistors = ITransistors(transistors_);
        circuits = ICircuits(circuits_);
        opener = IOpener(opener_);
        registry = ISiteRegistry(registry_);
        processorNumber = processorNumber_;
        _config(verifier_, feeRecipient_, platformBps_, setupMargin_, releaseFee_);
    }

    // ---------- views ----------

    /// NAND gates this contract holds in stock. New TapeOut processors price gates in BEM, so the
    /// platform buys gates in bulk (stockNand) and each deal burns one at tape-out.
    function nandStock() public view returns (uint256) {
        return transistors.balanceOf(address(this), 0);
    }

    /// OKB TapeOut charges to tape out and open one deal container right now.
    function tapeoutCost() public view returns (uint256) {
        uint256 gate = nandStock() > 0 ? 0 : transistors.mintPrice() + transistors.protocolFee();
        return gate + circuits.TAPEOUT_FEE() + opener.FEE();
    }

    /// Flat OKB setup fee for one deal: TapeOut cost + one container release fee + platform margin.
    function setupFee() public view returns (uint256) {
        return tapeoutCost() + releaseFee + setupMargin;
    }

    function getDeal(uint256 dealId) external view returns (Deal memory) {
        return _deals[dealId];
    }

    function hashAttestation(uint256 dealId, uint64 postId, Verdict verdict, uint64 checkedAt) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(ATTESTATION_TYPEHASH, dealId, postId, uint8(verdict), checkedAt)));
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------- deal flow ----------

    /// Project funds a deal. Pulls `terms.amount` of an allowed stablecoin into a fresh TapeOut container.
    function createDeal(Terms calldata t) external payable nonReentrant whenNotPaused returns (uint256 dealId) {
        if (!tokenAllowed[t.token] || t.kol == address(0) || t.amount == 0 || t.holdSecs == 0) revert BadTerms();
        if (t.postBy <= block.timestamp || t.notBefore >= t.postBy || bytes(t.handle).length == 0) revert BadTerms();
        uint256 fee = setupFee();
        if (msg.value < fee) revert FeeTooLow(msg.value, fee);

        // 1. Tape out this deal's own circuit (1 NAND) and open its ERC-6551 container.
        if (nandStock() == 0) transistors.mint{value: transistors.mintPrice() + transistors.protocolFee()}(0, 1);
        uint256 circuitId = circuits.tapeout{value: circuits.TAPEOUT_FEE()}(NETLIST, 1, 1);
        opener.open{value: opener.FEE()}(address(circuits), circuitId);
        address container = opener.accountOf(address(circuits), circuitId);

        // 2. Record the deal, then move the stablecoins straight into the container.
        dealId = ++dealCount;
        Deal storage d = _deals[dealId];
        d.funder = msg.sender;
        d.container = container;
        d.circuitId = circuitId;
        d.createdAt = uint64(block.timestamp);
        d.status = Status.Funded;
        d.terms = t;
        reservedOkb += releaseFee;

        IERC20(t.token).safeTransferFrom(msg.sender, container, t.amount);
        emit DealCreated(dealId, msg.sender, t.kol, t.token, t.amount, circuitId, container);

        if (msg.value > fee) _sendOkb(msg.sender, msg.value - fee);
    }

    /// KOL submits a verifier attestation that the post exists and meets the terms. Starts the hold window.
    function submitPost(uint256 dealId, uint64 postId, uint64 checkedAt, bytes calldata sig) external nonReentrant whenNotPaused {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Funded) revert BadStatus();
        if (msg.sender != d.terms.kol) revert NotKol();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        if (checkedAt > d.terms.postBy) revert TooLate();
        _checkSig(dealId, postId, Verdict.PostOk, checkedAt, sig);
        d.postId = postId;
        d.holdEnds = checkedAt + d.terms.holdSecs;
        d.status = Status.Live;
        emit PostAccepted(dealId, postId, d.holdEnds);
    }

    /// Pays the KOL once the verifier attests the post stayed up through the hold window. Anyone may send it;
    /// the money can only go to the KOL (minus the platform fee).
    function claim(uint256 dealId, uint64 checkedAt, bytes calldata sig) external nonReentrant whenNotPaused {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Live) revert BadStatus();
        if (checkedAt < d.holdEnds) revert TooEarly();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        _checkSig(dealId, d.postId, Verdict.HoldOk, checkedAt, sig);
        d.status = Status.Paid;

        uint256 amount = d.terms.amount;
        uint256 fee = (amount * platformBps) / 10_000;
        _pullFromContainer(d, address(this), amount);
        IERC20 token = IERC20(d.terms.token);
        if (fee > 0) token.safeTransfer(feeRecipient, fee);
        token.safeTransfer(d.terms.kol, amount - fee);
        emit Paid(dealId, d.terms.kol, amount - fee, fee);
        _writeReceipt(dealId, d);
    }

    /// Refunds the project when the verifier attests the post broke the terms during the hold window
    /// (deleted, or edited so a requirement is gone). Works while paused.
    function refundOnFail(uint256 dealId, uint64 checkedAt, bytes calldata sig) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Live) revert BadStatus();
        if (checkedAt >= d.holdEnds) revert TooLate();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        _checkSig(dealId, d.postId, Verdict.Fail, checkedAt, sig);
        _refund(dealId, d, 1);
    }

    /// Safety net, no signature needed. Refunds the project if no post was verified by postBy + 1 day,
    /// or if a live deal was not claimed within 3 days after its hold window. Works while paused.
    function refundTimeout(uint256 dealId) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (d.status == Status.Funded) {
            if (block.timestamp <= d.terms.postBy + POST_GRACE) revert TooEarly();
            _refund(dealId, d, 2);
        } else if (d.status == Status.Live) {
            if (block.timestamp <= d.holdEnds + CLAIM_GRACE) revert TooEarly();
            _refund(dealId, d, 3);
        } else {
            revert BadStatus();
        }
    }

    // ---------- admin ----------

    function setConfig(address verifier_, address feeRecipient_, uint16 platformBps_, uint256 setupMargin_, uint256 releaseFee_) external onlyOwner {
        _config(verifier_, feeRecipient_, platformBps_, setupMargin_, releaseFee_);
    }

    function setToken(address token, bool allowed) external onlyOwner {
        tokenAllowed[token] = allowed;
        emit ConfigChanged();
    }

    /// Buys NAND gates for future deals. `payToken` is the ERC-20 the processor charges in (BEM on new
    /// processors, address(0) for processors priced in OKB).
    function stockNand(address payToken, uint256 n) external payable onlyOwner {
        if (payToken != address(0)) IERC20(payToken).forceApprove(address(transistors), type(uint256).max);
        transistors.mint{value: msg.value}(0, n);
    }

    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    /// Withdraws collected setup margin. Never touches OKB reserved for pending releases.
    function withdrawOkb(address to, uint256 amount) external onlyOwner {
        require(amount <= address(this).balance - reservedOkb, "reserved");
        _sendOkb(to, amount);
    }

    // ---------- internals ----------

    function _config(address v, address f, uint16 bps, uint256 margin, uint256 rel) internal {
        if (v == address(0) || f == address(0) || bps > MAX_BPS) revert BadTerms();
        verifier = v;
        feeRecipient = f;
        platformBps = bps;
        setupMargin = margin;
        releaseFee = rel;
        emit ConfigChanged();
    }

    function _checkSig(uint256 dealId, uint64 postId, Verdict v, uint64 checkedAt, bytes calldata sig) internal view {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashAttestation(dealId, postId, v, checkedAt), sig);
        if (err != ECDSA.RecoverError.NoError || signer != verifier) revert BadSignature();
    }

    function _refund(uint256 dealId, Deal storage d, uint8 reason) internal {
        d.status = Status.Refunded;
        _pullFromContainer(d, d.funder, d.terms.amount);
        emit Refunded(dealId, d.funder, d.terms.amount, reason);
        _writeReceipt(dealId, d);
    }

    /// Moves funds out of the deal's container. This contract holds the circuit, so the container obeys it.
    function _pullFromContainer(Deal storage d, address to, uint256 amount) internal {
        uint256 fee = releaseFee;
        reservedOkb = reservedOkb >= fee ? reservedOkb - fee : 0;
        IContainer(d.container).execute{value: fee}(d.terms.token, 0, abi.encodeCall(IERC20.transfer, (to, amount)), 0);
    }

    /// Writes /receipt.json into the deal's own container, so every settled deal has an on-chain record
    /// readable at <circuitId>.2.<processor>.tape. Never blocks a payout.
    function _writeReceipt(uint256 dealId, Deal storage d) internal {
        bytes memory body = abi.encodePacked(
            '{"deal":', dealId.toString(),
            ',"status":"', d.status == Status.Paid ? "paid" : "refunded",
            '","post":"', uint256(d.postId).toString(),
            '","handle":"', d.terms.handle,
            '","amount":"', d.terms.amount.toString(),
            '","token":"', d.terms.token.toHexString(),
            '","kol":"', d.terms.kol.toHexString(),
            '","funder":"', d.funder.toHexString(),
            '","settledAt":', block.timestamp.toString(), "}"
        );
        // Keep enough gas for the receipt so a wallet's gas estimate can't skip it silently.
        if (gasleft() < (RECEIPT_GAS * 64) / 63 + 10_000) revert LowGas();
        try registry.putFile{gas: RECEIPT_GAS}(d.container, "/receipt.json", "application/json", sha256(body), body) {
            emit ReceiptWritten(dealId, d.container, true);
        } catch {
            emit ReceiptWritten(dealId, d.container, false);
        }
    }

    function _sendOkb(address to, uint256 amount) internal {
        (bool ok,) = payable(to).call{value: amount}("");
        require(ok, "okb");
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }

    function onERC1155Received(address, address, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata) external pure returns (bytes4) {
        return this.onERC1155BatchReceived.selector;
    }

    receive() external payable {}
}
