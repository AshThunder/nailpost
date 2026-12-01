// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import {DealEscrow} from "../src/DealEscrow.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IFactory {
    function createCPU(string calldata, string calldata, string calldata, uint256, uint256) external payable returns (address, address);
    function deployFee() external view returns (uint256);
    function cpuCount() external view returns (uint256);
}

interface IFactoryBem { function bem() external view returns (address); }

interface IReg {
    function read(address container, string calldata path) external view returns (bytes memory);
}

/// Token that tries to re-enter the escrow while the escrow is moving it.
contract ReentrantToken is ERC20 {
    DealEscrow public escrow;
    uint256 public target;
    bool public armed;
    bool public reentered;
    bytes public lastError;

    constructor() ERC20("Evil", "EVL") { _mint(msg.sender, 1e30); }
    function arm(DealEscrow e, uint256 id) external { escrow = e; target = id; armed = true; }

    function _update(address from, address to, uint256 v) internal override {
        super._update(from, to, v);
        if (armed && address(escrow) != address(0)) {
            armed = false;
            try escrow.refundTimeout(target) { reentered = true; } catch (bytes memory e) { lastError = e; }
        }
    }
}

contract DealEscrowTest is Test {
    address constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address constant OPENER = 0x536adD8F30f03b69f6fbF29d425A816A0dC50106;
    address constant REGISTRY = 0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6;
    address constant USDC = 0x74b7F16337b8972027F6196A17a631aC6dE26d22;
    uint256 constant RELEASE_FEE = 1.3e15;

    DealEscrow escrow;
    uint256 verifierPk = 0xA11CE;
    address funder = makeAddr("funder");
    address kol = makeAddr("kol");
    address treasury = makeAddr("treasury");
    address circuitsAddr;

    function setUp() public {
        IFactory f = IFactory(FACTORY);
        // Processor deploy fee is paid in BEM (TapeOut's token), pulled by transferFrom.
        address bem = IFactoryBem(FACTORY).bem();
        deal(bem, address(this), 1e18);
        IERC20(bem).approve(FACTORY, type(uint256).max);
        (address t, address c) = f.createCPU("Nailpost", "NAIL", "Nailpost deal circuits", 210000, 0);
        circuitsAddr = c;
        escrow = new DealEscrow(t, c, OPENER, REGISTRY, f.cpuCount() - 1, vm.addr(verifierPk), treasury, 250, 0.01 ether, RELEASE_FEE);
        escrow.setToken(USDC, true);
        // Stock 50 NAND gates for the Nailpost processor, paid in BEM.
        deal(bem, address(escrow), 1e10);
        escrow.stockNand(bem, 50);
        deal(USDC, funder, 10_000e6);
        vm.deal(funder, 10 ether);
        vm.prank(funder);
        IERC20(USDC).approve(address(escrow), type(uint256).max);
    }

    function _terms(address token, uint256 amount) internal view returns (DealEscrow.Terms memory t) {
        t = DealEscrow.Terms({
            kol: kol, token: token, amount: amount,
            notBefore: uint64(block.timestamp - 1 days), postBy: uint64(block.timestamp + 2 days), holdSecs: 1 days,
            handle: "nitesh_on_chain", link: "web3.okx.com/xlayer", tag: "@xlayerofficial", text: "TapeOut"
        });
    }

    function _create(uint256 amount) internal returns (uint256 id) {
        uint256 fee = escrow.setupFee();
        vm.prank(funder);
        id = escrow.createDeal{value: fee}(_terms(USDC, amount));
    }

    function _sig(uint256 pk, uint256 id, uint64 postId, DealEscrow.Verdict v, uint64 at) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, escrow.hashAttestation(id, postId, v, at));
        return abi.encodePacked(r, s, vv);
    }

    function _live(uint256 id, uint64 postId) internal returns (uint64 at) {
        at = uint64(block.timestamp);
        bytes memory s = _sig(verifierPk, id, postId, DealEscrow.Verdict.PostOk, at);
        vm.prank(kol);
        escrow.submitPost(id, postId, at, s);
    }

    function test_createDeal_containerHoldsFunds() public {
        uint256 before = funder.balance;
        uint256 fee = escrow.setupFee();
        vm.prank(funder);
        uint256 id = escrow.createDeal{value: fee + 1 ether}(_terms(USDC, 500e6));
        DealEscrow.Deal memory d = escrow.getDeal(id);
        assertEq(IERC20(USDC).balanceOf(d.container), 500e6, "container funded");
        assertEq(IERC721Like(circuitsAddr).ownerOf(d.circuitId), address(escrow), "escrow holds circuit");
        assertEq(before - funder.balance, fee, "excess OKB returned");
        assertEq(escrow.reservedOkb(), RELEASE_FEE);
        emit log_named_uint("setup fee wei", fee);
        emit log_named_uint("processor", escrow.processorNumber());
    }

    function test_createDeal_feeTooLow() public {
        uint256 fee = escrow.setupFee();
        DealEscrow.Terms memory t = _terms(USDC, 1e6);
        vm.prank(funder);
        vm.expectRevert(abi.encodeWithSelector(DealEscrow.FeeTooLow.selector, fee - 1, fee));
        escrow.createDeal{value: fee - 1}(t);
    }

    function test_release_paysKolMinusFee_andWritesReceipt() public {
        uint256 id = _create(1000e6);
        _live(id, 2121998480394555466);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.holdEnds);
        bytes memory s = _sig(verifierPk, id, d.postId, DealEscrow.Verdict.HoldOk, d.holdEnds);
        vm.prank(makeAddr("anyone"));
        escrow.claim(id, d.holdEnds, s);
        assertEq(IERC20(USDC).balanceOf(kol), 975e6, "kol net");
        assertEq(IERC20(USDC).balanceOf(treasury), 25e6, "2.5% fee");
        assertEq(IERC20(USDC).balanceOf(d.container), 0);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Paid));
        assertEq(escrow.reservedOkb(), 0);
        string memory receipt = string(IReg(REGISTRY).read(d.container, "/receipt.json"));
        emit log_named_string("receipt", receipt);
        assertGt(bytes(receipt).length, 50);
    }

    function test_claim_beforeHoldEnds_reverts() public {
        uint256 id = _create(100e6);
        _live(id, 1);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        uint64 at = d.holdEnds - 1;
        bytes memory s = _sig(verifierPk, id, 1, DealEscrow.Verdict.HoldOk, at);
        vm.warp(at);
        vm.expectRevert(DealEscrow.TooEarly.selector);
        escrow.claim(id, at, s);
    }

    function test_refundOnFail_returnsFunds() public {
        uint256 id = _create(300e6);
        _live(id, 7);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(block.timestamp + 1 hours);
        uint64 at = uint64(block.timestamp);
        uint256 bal = IERC20(USDC).balanceOf(funder);
        escrow.refundOnFail(id, at, _sig(verifierPk, id, 7, DealEscrow.Verdict.Fail, at));
        assertEq(IERC20(USDC).balanceOf(funder) - bal, 300e6);
        assertEq(IERC20(USDC).balanceOf(d.container), 0);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    function test_refundOnFail_afterHold_reverts() public {
        uint256 id = _create(300e6);
        _live(id, 7);
        uint64 at = escrow.getDeal(id).holdEnds;
        vm.warp(at);
        bytes memory s = _sig(verifierPk, id, 7, DealEscrow.Verdict.Fail, at);
        vm.expectRevert(DealEscrow.TooLate.selector);
        escrow.refundOnFail(id, at, s);
    }

    function test_timeout_noPost() public {
        uint256 id = _create(200e6);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.terms.postBy + escrow.POST_GRACE());
        vm.expectRevert(DealEscrow.TooEarly.selector);
        escrow.refundTimeout(id);
        vm.warp(d.terms.postBy + escrow.POST_GRACE() + 1);
        uint256 bal = IERC20(USDC).balanceOf(funder);
        escrow.refundTimeout(id);
        assertEq(IERC20(USDC).balanceOf(funder) - bal, 200e6);
    }

    function test_lowGas_cannotSkipReceipt() public {
        uint256 id = _create(200e6);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.terms.postBy + escrow.POST_GRACE() + 1);
        // Enough gas for the refund itself but not for the receipt: must revert, not settle without a receipt.
        (bool ok, bytes memory ret) = address(escrow).call{gas: 300_000}(abi.encodeCall(DealEscrow.refundTimeout, (id)));
        assertFalse(ok);
        assertEq(bytes4(ret), DealEscrow.LowGas.selector);
        escrow.refundTimeout(id);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    function test_timeout_unclaimed() public {
        uint256 id = _create(200e6);
        _live(id, 9);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.holdEnds + escrow.CLAIM_GRACE() + 1);
        escrow.refundTimeout(id);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    function test_wrongSigner_reverts() public {
        uint256 id = _create(100e6);
        uint64 at = uint64(block.timestamp);
        bytes memory s = _sig(0xBAD, id, 1, DealEscrow.Verdict.PostOk, at);
        vm.prank(kol);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.submitPost(id, 1, at, s);
    }

    function test_wrongVerdict_or_otherDeal_reverts() public {
        uint256 a = _create(100e6);
        uint256 b = _create(100e6);
        uint64 at = uint64(block.timestamp);
        bytes memory forA = _sig(verifierPk, a, 1, DealEscrow.Verdict.PostOk, at);
        vm.startPrank(kol);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.submitPost(b, 1, at, forA); // replay on another deal
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.submitPost(a, 2, at, forA); // different post id
        vm.stopPrank();
        _live(a, 1);
        DealEscrow.Deal memory d = escrow.getDeal(a);
        vm.warp(d.holdEnds);
        bytes memory postOkAsClaim = _sig(verifierPk, a, 1, DealEscrow.Verdict.PostOk, d.holdEnds);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.claim(a, d.holdEnds, postOkAsClaim);
    }

    function test_onlyKolSubmits() public {
        uint256 id = _create(100e6);
        uint64 at = uint64(block.timestamp);
        bytes memory s = _sig(verifierPk, id, 1, DealEscrow.Verdict.PostOk, at);
        vm.prank(funder);
        vm.expectRevert(DealEscrow.NotKol.selector);
        escrow.submitPost(id, 1, at, s);
    }

    function test_reentrancy_blocked() public {
        ReentrantToken evil = new ReentrantToken();
        escrow.setToken(address(evil), true);
        evil.transfer(funder, 1e24);
        vm.prank(funder);
        evil.approve(address(escrow), type(uint256).max);
        uint256 fee = escrow.setupFee();
        vm.prank(funder);
        uint256 id = escrow.createDeal{value: fee}(_terms(address(evil), 1e18));
        uint64 at = uint64(block.timestamp);
        bytes memory s = _sig(verifierPk, id, 5, DealEscrow.Verdict.PostOk, at);
        vm.prank(kol);
        escrow.submitPost(id, 5, at, s);
        vm.warp(escrow.getDeal(id).holdEnds + 1 hours);
        evil.arm(escrow, id);
        uint64 claimAt = escrow.getDeal(id).holdEnds;
        escrow.claim(id, claimAt, _sig(verifierPk, id, 5, DealEscrow.Verdict.HoldOk, claimAt));
        assertFalse(evil.reentered(), "reentry must fail");
        assertEq(bytes4(evil.lastError()), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(evil.balanceOf(kol), 1e18 - (1e18 * 250) / 10_000);
    }

    function test_pause_blocksNewDeals_notRefunds() public {
        uint256 id = _create(100e6);
        escrow.pause();
        DealEscrow.Terms memory t = _terms(USDC, 1e6);
        uint256 fee = escrow.setupFee();
        vm.prank(funder);
        vm.expectRevert();
        escrow.createDeal{value: fee}(t);
        vm.warp(escrow.getDeal(id).terms.postBy + escrow.POST_GRACE() + 1);
        escrow.refundTimeout(id);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    function test_withdrawOkb_keepsReserve() public {
        _create(100e6);
        uint256 free = address(escrow).balance - escrow.reservedOkb();
        vm.expectRevert(bytes("reserved"));
        escrow.withdrawOkb(treasury, free + 1);
        escrow.withdrawOkb(treasury, free);
        assertEq(address(escrow).balance, RELEASE_FEE);
    }

    function test_strangerCannotMoveContainerFunds() public {
        uint256 id = _create(100e6);
        address c = escrow.getDeal(id).container;
        vm.deal(address(this), 1 ether);
        vm.expectRevert();
        IContainerLike(c).execute{value: RELEASE_FEE}(USDC, 0, abi.encodeCall(IERC20.transfer, (address(this), 1)), 0);
    }
}

interface IERC721Like { function ownerOf(uint256) external view returns (address); }
interface IContainerLike { function execute(address, uint256, bytes calldata, uint8) external payable returns (bytes memory); }
