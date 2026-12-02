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
    enum Verdict { None, PostOk, Unused, Fail }

    /// One deal = one creator slot. A campaign is N deals sharing a campaignId and the same funder.
    struct Terms {
        address kol;        // creator wallet; address(0) = open slot anyone can claim
        address token;
        uint256 amount;
        uint64 notBefore;   // earliest accepted post time (unix seconds)
        uint64 postBy;      // post must be verified by this time
        string handle;      // creator X handle, lowercase, no @; empty for an open slot
        string link;        // required link substring, may be empty
        string tag;         // required @mention or #tag, may be empty
        string text;        // required text, may be empty
        uint64[] at;        // payout dates, 1 to 3, strictly increasing, first >= postBy
        uint16[] bps;       // share of `amount` per date, sums to 10000
    }

    struct Deal {
        address funder;
        address container;
        uint256 circuitId;
        uint256 campaignId;
        uint256 released;    // gross amount paid out so far (before fee)
        uint128 okbLeft;     // OKB still reserved for this deal's container pulls
        uint64 createdAt;
        uint64 acceptedAt;   // when the post was verified
        uint64 claimedAt;    // when an open slot was claimed
        uint64 postId;
        uint8 nextTranche;
        bool open;           // funded as an open slot
        Status status;
        Terms terms;
    }

    bytes32 public constant ATTESTATION_TYPEHASH =
        keccak256("Attestation(uint256 dealId,uint64 postId,uint8 verdict,uint64 checkedAt)");
    bytes32 public constant TRANCHE_TYPEHASH =
        keccak256("Tranche(uint256 dealId,uint64 postId,uint8 index,uint64 checkedAt)");
    /// One NAND gate: out = NOT in. The smallest circuit TapeOut accepts.
    bytes public constant NETLIST = hex"00000002000002";
    uint64 public constant POST_GRACE = 1 days;
    uint64 public constant CLAIM_GRACE = 3 days;   // unclaimed payout window after each date
    uint64 public constant SLOT_TTL = 72 hours;    // an open-slot claim lapses without an accepted post
    uint256 public constant RECEIPT_GAS = 450_000;
    uint16 public constant MAX_BPS = 1000;
    uint8 public constant MAX_TRANCHES = 3;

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
    uint256 public campaignCount;

    mapping(uint256 => Deal) private _deals;
    mapping(address => bool) public tokenAllowed;
    mapping(uint256 => address) public campaignFunder;
    /// campaignId => wallet => dealId holding it (one slot per wallet per campaign)
    mapping(uint256 => mapping(address => uint256)) public walletSlot;
    /// campaignId => keccak(handle) => dealId holding it (one slot per handle per campaign)
    mapping(uint256 => mapping(bytes32 => uint256)) public handleSlot;

    event DealCreated(uint256 indexed dealId, address indexed funder, address indexed kol, address token, uint256 amount, uint256 circuitId, address container, uint256 campaignId);
    event SlotClaimed(uint256 indexed dealId, address indexed kol, string handle, uint256 campaignId);
    event SlotReopened(uint256 indexed dealId, address indexed kol, uint8 reason); // 1 revoked, 2 lapsed
    event PostAccepted(uint256 indexed dealId, uint64 postId, uint64 firstPayoutAt);
    event TranchePaid(uint256 indexed dealId, address indexed kol, uint8 index, uint256 net, uint256 fee);
    event Refunded(uint256 indexed dealId, address indexed funder, uint256 amount, uint8 reason);
    event ReceiptWritten(uint256 indexed dealId, address container, bool ok);
    event ConfigChanged();

    error BadStatus();
    error BadSignature();
    error BadTerms();
    error BadHandle();
    error TooEarly();
    error TooLate();
    error NotKol();
    error NotFunder();
    error SlotTaken();
    error LowGas();
    error FeeTooLow(uint256 sent, uint256 required);

    constructor(
        address transistors_, address circuits_, address opener_, address registry_, uint256 processorNumber_,
        address verifier_, address feeRecipient_, uint16 platformBps_, uint256 setupMargin_, uint256 releaseFee_
    ) EIP712("Nailpost", "2") Ownable(msg.sender) {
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

    /// Flat OKB setup fee for one deal (one creator slot) paid in `tranches` payouts: TapeOut cost, one
    /// container release fee per payout (a refund replaces the payouts it cancels), and the platform margin.
    function setupFee(uint256 tranches) public view returns (uint256) {
        if (tranches == 0 || tranches > MAX_TRANCHES) revert BadTerms();
        return tapeoutCost() + releaseFee * tranches + setupMargin;
    }

    function getDeal(uint256 dealId) external view returns (Deal memory) {
        return _deals[dealId];
    }

    /// Gross amount of payout `index` (before the platform fee). Rounding dust goes to the last one.
    function trancheAmount(uint256 dealId, uint256 index) public view returns (uint256) {
        Terms storage t = _deals[dealId].terms;
        if (index >= t.at.length) revert BadTerms();
        if (index == t.at.length - 1) {
            uint256 before;
            for (uint256 i; i < index; i++) before += (t.amount * t.bps[i]) / 10_000;
            return t.amount - before;
        }
        return (t.amount * t.bps[index]) / 10_000;
    }

    function hashAttestation(uint256 dealId, uint64 postId, Verdict verdict, uint64 checkedAt) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(ATTESTATION_TYPEHASH, dealId, postId, uint8(verdict), checkedAt)));
    }

    function hashTranche(uint256 dealId, uint64 postId, uint8 index, uint64 checkedAt) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(TRANCHE_TYPEHASH, dealId, postId, index, checkedAt)));
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------- deal flow ----------

    /// Project funds one creator slot. `campaignId` 0 starts a new campaign; otherwise the slot joins a
    /// campaign this sender started. Pulls `terms.amount` of an allowed stablecoin into a fresh TapeOut container.
    function createDeal(Terms calldata t, uint256 campaignId) external payable nonReentrant whenNotPaused returns (uint256 dealId) {
        _checkTerms(t);
        uint256 fee = setupFee(t.at.length);
        if (msg.value < fee) revert FeeTooLow(msg.value, fee);
        if (campaignId == 0) {
            campaignId = ++campaignCount;
            campaignFunder[campaignId] = msg.sender;
        } else if (campaignFunder[campaignId] != msg.sender) {
            revert NotFunder();
        }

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
        d.campaignId = campaignId;
        d.createdAt = uint64(block.timestamp);
        d.status = Status.Funded;
        d.open = t.kol == address(0);
        d.terms = t;
        uint256 okb = releaseFee * t.at.length;
        d.okbLeft = uint128(okb);
        reservedOkb += okb;
        if (!d.open) _bindSlot(campaignId, dealId, t.kol, t.handle);

        IERC20(t.token).safeTransferFrom(msg.sender, container, t.amount);
        emit DealCreated(dealId, msg.sender, t.kol, t.token, t.amount, circuitId, container, campaignId);

        if (msg.value > fee) _sendOkb(msg.sender, msg.value - fee);
    }

    /// A creator takes an open slot. Binds the sender and the X handle; no money moves. One slot per
    /// wallet and per handle in a campaign. A lapsed claim (no accepted post within 72h) is replaced.
    function claimSlot(uint256 dealId, string calldata handle) external nonReentrant whenNotPaused {
        Deal storage d = _deals[dealId];
        if (!d.open || d.status != Status.Funded) revert BadStatus();
        if (block.timestamp > d.terms.postBy) revert TooLate();
        if (msg.sender == d.funder) revert NotKol();
        if (d.terms.kol != address(0)) {
            if (block.timestamp <= d.claimedAt + SLOT_TTL) revert SlotTaken();
            _reopen(dealId, d, 2);
        }
        _checkHandle(handle);
        _bindSlot(d.campaignId, dealId, msg.sender, handle);
        d.terms.kol = msg.sender;
        d.terms.handle = handle;
        d.claimedAt = uint64(block.timestamp);
        emit SlotClaimed(dealId, msg.sender, handle, d.campaignId);
    }

    /// The project takes a claimed open slot back before a post is accepted.
    function revokeClaim(uint256 dealId) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (msg.sender != d.funder) revert NotFunder();
        if (!d.open || d.status != Status.Funded || d.terms.kol == address(0)) revert BadStatus();
        _reopen(dealId, d, 1);
    }

    /// Anyone can reopen a slot whose claim lapsed (no accepted post within 72h of the claim).
    function reopenLapsed(uint256 dealId) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (!d.open || d.status != Status.Funded || d.terms.kol == address(0)) revert BadStatus();
        if (block.timestamp <= d.claimedAt + SLOT_TTL) revert TooEarly();
        _reopen(dealId, d, 2);
    }

    /// Creator submits a verifier attestation that the post exists, is by the bound handle, and meets the terms.
    function submitPost(uint256 dealId, uint64 postId, uint64 checkedAt, bytes calldata sig) external nonReentrant whenNotPaused {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Funded) revert BadStatus();
        if (msg.sender != d.terms.kol || msg.sender == address(0)) revert NotKol();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        if (checkedAt > d.terms.postBy) revert TooLate();
        if (d.open && (checkedAt < d.claimedAt || checkedAt > d.claimedAt + SLOT_TTL)) revert TooLate();
        _checkSig(dealId, postId, Verdict.PostOk, checkedAt, sig);
        d.postId = postId;
        d.acceptedAt = checkedAt;
        d.status = Status.Live;
        emit PostAccepted(dealId, postId, d.terms.at[0]);
    }

    /// Pays payout `index` once the verifier attests the post was still live and on terms at or after
    /// that payout's date. Payouts go in order. Anyone may send it; money only goes to the creator.
    function claimTranche(uint256 dealId, uint8 index, uint64 checkedAt, bytes calldata sig) external nonReentrant whenNotPaused {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Live) revert BadStatus();
        if (index != d.nextTranche) revert BadTerms();
        if (checkedAt < d.terms.at[index]) revert TooEarly();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashTranche(dealId, d.postId, index, checkedAt), sig);
        if (err != ECDSA.RecoverError.NoError || signer != verifier) revert BadSignature();

        uint256 amount = trancheAmount(dealId, index);
        d.released += amount;
        d.nextTranche = index + 1;
        bool last = d.nextTranche == d.terms.at.length;
        if (last) d.status = Status.Paid;

        uint256 fee = (amount * platformBps) / 10_000;
        _pullFromContainer(d, address(this), amount);
        if (last) _settleOkb(d);
        IERC20 token = IERC20(d.terms.token);
        if (fee > 0) token.safeTransfer(feeRecipient, fee);
        token.safeTransfer(d.terms.kol, amount - fee);
        emit TranchePaid(dealId, d.terms.kol, index, amount - fee, fee);
        _writeReceipt(dealId, d, index + 1);
    }

    /// Refunds every unreleased payout when the verifier attests the post broke the terms (deleted, or
    /// edited so a requirement is gone) after it was accepted. Released payouts stay paid. No fee. Works while paused.
    function refundOnFail(uint256 dealId, uint64 checkedAt, bytes calldata sig) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (d.status != Status.Live) revert BadStatus();
        if (checkedAt < d.acceptedAt) revert TooEarly();
        if (checkedAt > block.timestamp + 10 minutes) revert TooEarly();
        _checkSig(dealId, d.postId, Verdict.Fail, checkedAt, sig);
        _refund(dealId, d, 1);
    }

    /// Safety net, no signature needed. Refunds the project if no post was verified by postBy + 1 day
    /// (open slots included), or if the next payout went unclaimed 3 days past its date. Works while paused.
    function refundTimeout(uint256 dealId) external nonReentrant {
        Deal storage d = _deals[dealId];
        if (d.status == Status.Funded) {
            if (block.timestamp <= d.terms.postBy + POST_GRACE) revert TooEarly();
            _refund(dealId, d, 2);
        } else if (d.status == Status.Live) {
            if (block.timestamp <= d.terms.at[d.nextTranche] + CLAIM_GRACE) revert TooEarly();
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

    function _checkTerms(Terms calldata t) internal view {
        if (!tokenAllowed[t.token] || t.amount == 0) revert BadTerms();
        if (t.postBy <= block.timestamp || t.notBefore >= t.postBy) revert BadTerms();
        uint256 n = t.at.length;
        if (n == 0 || n > MAX_TRANCHES || t.bps.length != n || t.at[0] < t.postBy) revert BadTerms();
        uint256 sum;
        for (uint256 i; i < n; i++) {
            if (t.bps[i] == 0) revert BadTerms();
            if (i > 0 && t.at[i] <= t.at[i - 1]) revert BadTerms();
            sum += t.bps[i];
        }
        if (sum != 10_000) revert BadTerms();
        if (t.kol == address(0)) {
            if (bytes(t.handle).length != 0) revert BadHandle();
        } else {
            _checkHandle(t.handle);
        }
    }

    /// X handles: 1 to 15 chars of a-z, 0-9 or _, stored lowercase.
    function _checkHandle(string memory h) internal pure {
        bytes memory b = bytes(h);
        if (b.length == 0 || b.length > 15) revert BadHandle();
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            if (!((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x5f)) revert BadHandle();
        }
    }

    function _bindSlot(uint256 campaignId, uint256 dealId, address kol, string memory handle) internal {
        bytes32 h = keccak256(bytes(handle));
        if (walletSlot[campaignId][kol] != 0 || handleSlot[campaignId][h] != 0) revert SlotTaken();
        walletSlot[campaignId][kol] = dealId;
        handleSlot[campaignId][h] = dealId;
    }

    function _reopen(uint256 dealId, Deal storage d, uint8 reason) internal {
        address kol = d.terms.kol;
        delete walletSlot[d.campaignId][kol];
        delete handleSlot[d.campaignId][keccak256(bytes(d.terms.handle))];
        d.terms.kol = address(0);
        d.terms.handle = "";
        d.claimedAt = 0;
        emit SlotReopened(dealId, kol, reason);
    }

    function _checkSig(uint256 dealId, uint64 postId, Verdict v, uint64 checkedAt, bytes calldata sig) internal view {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashAttestation(dealId, postId, v, checkedAt), sig);
        if (err != ECDSA.RecoverError.NoError || signer != verifier) revert BadSignature();
    }

    function _refund(uint256 dealId, Deal storage d, uint8 reason) internal {
        d.status = Status.Refunded;
        uint256 left = d.terms.amount - d.released;
        _pullFromContainer(d, d.funder, left);
        _settleOkb(d);
        emit Refunded(dealId, d.funder, left, reason);
        _writeReceipt(dealId, d, 0);
    }

    /// Frees OKB reserved for payouts that will never happen (the deal is settled).
    function _settleOkb(Deal storage d) internal {
        uint256 left = d.okbLeft;
        d.okbLeft = 0;
        reservedOkb = reservedOkb >= left ? reservedOkb - left : 0;
    }

    /// Moves funds out of the deal's container. This contract holds the circuit, so the container obeys it.
    function _pullFromContainer(Deal storage d, address to, uint256 amount) internal {
        uint256 fee = releaseFee;
        uint256 used = fee < d.okbLeft ? fee : d.okbLeft;
        d.okbLeft -= uint128(used);
        reservedOkb = reservedOkb >= used ? reservedOkb - used : 0;
        IContainer(d.container).execute{value: fee}(d.terms.token, 0, abi.encodeCall(IERC20.transfer, (to, amount)), 0);
    }

    /// Writes a JSON receipt into the deal's own container, readable at <circuitId>.2.<processor>.tape:
    /// /payout-<n>.json for each payout before the last, /receipt.json when the deal settles. Never blocks a payout.
    function _writeReceipt(uint256 dealId, Deal storage d, uint256 payout) internal {
        bool settled = d.status == Status.Paid || d.status == Status.Refunded;
        string memory status = d.status == Status.Paid ? "paid" : d.status == Status.Refunded ? "refunded" : "partial";
        bytes memory body = abi.encodePacked(
            '{"deal":', dealId.toString(),
            ',"campaign":', d.campaignId.toString(),
            ',"status":"', status,
            '","payout":', payout.toString(),
            ',"payouts":', d.terms.at.length.toString(),
            ',"post":"', uint256(d.postId).toString(),
            '","handle":"', d.terms.handle,
            '","amount":"', d.terms.amount.toString()
        );
        body = abi.encodePacked(body,
            '","released":"', d.released.toString(),
            '","token":"', d.terms.token.toHexString(),
            '","kol":"', d.terms.kol.toHexString(),
            '","funder":"', d.funder.toHexString(),
            '","at":', block.timestamp.toString(), "}"
        );
        string memory path = settled ? "/receipt.json" : string.concat("/payout-", payout.toString(), ".json");
        // Keep enough gas for the receipt so a wallet's gas estimate can't skip it silently.
        if (gasleft() < (RECEIPT_GAS * 64) / 63 + 10_000) revert LowGas();
        try registry.putFile{gas: RECEIPT_GAS}(d.container, path, "application/json", sha256(body), body) {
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
