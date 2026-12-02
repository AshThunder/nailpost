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
    address kol2 = makeAddr("kol2");
    address treasury = makeAddr("treasury");
    address circuitsAddr;

    function setUp() public {
        IFactory f = IFactory(FACTORY);
        address bem = IFactoryBem(FACTORY).bem();
        deal(bem, address(this), 1e18);
        IERC20(bem).approve(FACTORY, type(uint256).max);
        (address t, address c) = f.createCPU("Nailpost", "NAIL", "Nailpost deal circuits", 210000, 0);
        circuitsAddr = c;
        escrow = new DealEscrow(t, c, OPENER, REGISTRY, f.cpuCount() - 1, vm.addr(verifierPk), treasury, 250, 0.01 ether, RELEASE_FEE);
        escrow.setToken(USDC, true);
        deal(bem, address(escrow), 1e10);
        escrow.stockNand(bem, 50);
        deal(USDC, funder, 100_000e6);
        vm.deal(funder, 100 ether);
        vm.prank(funder);
        IERC20(USDC).approve(address(escrow), type(uint256).max);
    }

    // ---------- helpers ----------

    function _sched(uint256 n) internal view returns (uint64[] memory at, uint16[] memory bps) {
        at = new uint64[](n);
        bps = new uint16[](n);
        uint64 base = uint64(block.timestamp + 2 days);
        if (n == 1) { at[0] = base + 1 days; bps[0] = 10_000; }
        else if (n == 2) { at[0] = base + 30 days; at[1] = base + 60 days; bps[0] = 6000; bps[1] = 4000; }
        else { at[0] = base + 30 days; at[1] = base + 60 days; at[2] = base + 90 days; bps[0] = 5000; bps[1] = 3000; bps[2] = 2000; }
    }

    function _terms(address token, uint256 amount, address k, string memory h, uint256 n) internal view returns (DealEscrow.Terms memory t) {
        (uint64[] memory at, uint16[] memory bps) = _sched(n);
        t = DealEscrow.Terms({
            kol: k, token: token, amount: amount,
            notBefore: uint64(block.timestamp - 1 days), postBy: uint64(block.timestamp + 2 days),
            handle: h, link: "web3.okx.com/xlayer", tag: "#tapeout", text: "TapeOut",
            at: at, bps: bps
        });
    }

    function _terms(address token, uint256 amount) internal view returns (DealEscrow.Terms memory) {
        return _terms(token, amount, kol, "nitesh_on_chain", 1);
    }

    function _create(uint256 amount) internal returns (uint256 id) {
        return _createT(_terms(USDC, amount), 0);
    }

    function _createT(DealEscrow.Terms memory t, uint256 campaignId) internal returns (uint256 id) {
        uint256 fee = escrow.setupFee(t.at.length);
        vm.prank(funder);
        id = escrow.createDeal{value: fee}(t, campaignId);
    }

    function _sig(uint256 pk, uint256 id, uint64 postId, DealEscrow.Verdict v, uint64 at) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(pk, escrow.hashAttestation(id, postId, v, at));
        return abi.encodePacked(r, s, vv);
    }

    function _tsig(uint256 id, uint64 postId, uint8 index, uint64 at) internal view returns (bytes memory) {
        (uint8 vv, bytes32 r, bytes32 s) = vm.sign(verifierPk, escrow.hashTranche(id, postId, index, at));
        return abi.encodePacked(r, s, vv);
    }

    function _liveAs(address who, uint256 id, uint64 postId) internal {
        uint64 at = uint64(block.timestamp);
        bytes memory s = _sig(verifierPk, id, postId, DealEscrow.Verdict.PostOk, at);
        vm.prank(who);
        escrow.submitPost(id, postId, at, s);
    }

    function _live(uint256 id, uint64 postId) internal { _liveAs(kol, id, postId); }

    function _payTranche(uint256 id, uint8 index) internal {
        DealEscrow.Deal memory d = escrow.getDeal(id);
        uint64 at = d.terms.at[index];
        if (block.timestamp < at) vm.warp(at);
        escrow.claimTranche(id, index, at, _tsig(id, d.postId, index, at));
    }

    // ---------- creation ----------

    function test_createDeal_containerHoldsFunds() public {
        uint256 before = funder.balance;
        uint256 fee = escrow.setupFee(1);
        vm.prank(funder);
        uint256 id = escrow.createDeal{value: fee + 1 ether}(_terms(USDC, 500e6), 0);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        assertEq(IERC20(USDC).balanceOf(d.container), 500e6, "container funded");
        assertEq(IERC721Like(circuitsAddr).ownerOf(d.circuitId), address(escrow), "escrow holds circuit");
        assertEq(before - funder.balance, fee, "excess OKB returned");
        assertEq(escrow.reservedOkb(), RELEASE_FEE);
        assertEq(d.campaignId, 1);
        emit log_named_uint("setup fee wei (1 payout)", fee);
    }

    function test_setupFee_scalesWithPayouts() public view {
        assertEq(escrow.setupFee(3) - escrow.setupFee(1), 2 * RELEASE_FEE);
    }

    function test_createDeal_feeTooLow() public {
        uint256 fee = escrow.setupFee(1);
        DealEscrow.Terms memory t = _terms(USDC, 1e6);
        vm.prank(funder);
        vm.expectRevert(abi.encodeWithSelector(DealEscrow.FeeTooLow.selector, fee - 1, fee));
        escrow.createDeal{value: fee - 1}(t, 0);
    }

    function test_createDeal_rejectsBadSchedules() public {
        DealEscrow.Terms memory t = _terms(USDC, 100e6, kol, "a", 3);
        uint256 fee = escrow.setupFee(3);
        t.bps[2] = 1999; // sum 9999
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadTerms.selector);
        escrow.createDeal{value: fee}(t, 0);
        t = _terms(USDC, 100e6, kol, "a", 3);
        t.at[2] = t.at[1]; // not increasing
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadTerms.selector);
        escrow.createDeal{value: fee}(t, 0);
        t = _terms(USDC, 100e6, kol, "a", 1);
        t.at[0] = t.postBy - 1; // first payout before the post deadline
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadTerms.selector);
        escrow.createDeal{value: fee}(t, 0);
        t = _terms(USDC, 100e6, kol, "Bad Handle", 1);
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadHandle.selector);
        escrow.createDeal{value: fee}(t, 0);
        t = _terms(USDC, 100e6, address(0), "someone", 1); // open slot must not carry a handle
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadHandle.selector);
        escrow.createDeal{value: fee}(t, 0);
    }

    function test_campaign_onlyFunderAddsSlots() public {
        uint256 a = _createT(_terms(USDC, 50e6, address(0), "", 1), 0);
        uint256 cid = escrow.getDeal(a).campaignId;
        _createT(_terms(USDC, 50e6, address(0), "", 1), cid);
        assertEq(escrow.getDeal(a + 1).campaignId, cid);
        DealEscrow.Terms memory t = _terms(USDC, 50e6, address(0), "", 1);
        uint256 fee = escrow.setupFee(1);
        address other = makeAddr("other");
        vm.deal(other, 1 ether);
        vm.prank(other);
        vm.expectRevert(DealEscrow.NotFunder.selector);
        escrow.createDeal{value: fee}(t, cid);
    }

    // ---------- single payout (classic deal) ----------

    function test_singlePayout_paysKolMinusFee_andWritesReceipt() public {
        uint256 id = _create(1000e6);
        _live(id, 2121998480394555466);
        _payTranche(id, 0);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        assertEq(IERC20(USDC).balanceOf(kol), 975e6, "kol net");
        assertEq(IERC20(USDC).balanceOf(treasury), 25e6, "2.5% fee");
        assertEq(IERC20(USDC).balanceOf(d.container), 0);
        assertEq(uint8(d.status), uint8(DealEscrow.Status.Paid));
        assertEq(escrow.reservedOkb(), 0);
        string memory receipt = string(IReg(REGISTRY).read(d.container, "/receipt.json"));
        emit log_named_string("receipt", receipt);
        assertGt(bytes(receipt).length, 50);
    }

    // ---------- tranches ----------

    function test_tranches_payInOrder_withFeeEach_andDustToLast() public {
        uint256 amount = 100e6 + 7; // dust
        uint256 id = _createT(_terms(USDC, amount, kol, "nitesh_on_chain", 3), 0);
        assertEq(escrow.reservedOkb(), 3 * RELEASE_FEE);
        _live(id, 77);
        DealEscrow.Deal memory d = escrow.getDeal(id);

        // Cannot skip ahead or claim early.
        vm.warp(d.terms.at[1]);
        bytes memory s1 = _tsig(id, 77, 1, d.terms.at[1]);
        vm.expectRevert(DealEscrow.BadTerms.selector);
        escrow.claimTranche(id, 1, d.terms.at[1], s1);
        uint64 early = d.terms.at[0] - 1;
        bytes memory e0 = _tsig(id, 77, 0, early);
        vm.expectRevert(DealEscrow.TooEarly.selector);
        escrow.claimTranche(id, 0, early, e0);

        uint256 g0 = escrow.trancheAmount(id, 0);
        uint256 g1 = escrow.trancheAmount(id, 1);
        uint256 g2 = escrow.trancheAmount(id, 2);
        assertEq(g0 + g1 + g2, amount, "tranches sum to amount");
        assertEq(g2, amount - (amount * 5000) / 10_000 - (amount * 3000) / 10_000, "dust in last");

        vm.prank(makeAddr("anyone"));
        _payTranche(id, 0);
        assertEq(IERC20(USDC).balanceOf(kol), g0 - (g0 * 250) / 10_000);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Live));
        assertGt(IReg(REGISTRY).read(d.container, "/payout-1.json").length, 50, "per-payout receipt");
        _payTranche(id, 1);
        _payTranche(id, 2);
        uint256 fees = (g0 * 250) / 10_000 + (g1 * 250) / 10_000 + (g2 * 250) / 10_000;
        assertEq(IERC20(USDC).balanceOf(kol), amount - fees, "kol total");
        assertEq(IERC20(USDC).balanceOf(treasury), fees, "fee per payout");
        assertEq(IERC20(USDC).balanceOf(d.container), 0);
        d = escrow.getDeal(id);
        assertEq(uint8(d.status), uint8(DealEscrow.Status.Paid));
        assertEq(d.released, amount);
        assertEq(escrow.reservedOkb(), 0);
        emit log_named_string("final receipt", string(IReg(REGISTRY).read(d.container, "/receipt.json")));
    }

    function test_tranche_wrongIndexSig_reverts() public {
        uint256 id = _createT(_terms(USDC, 100e6, kol, "k", 3), 0);
        _live(id, 5);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.terms.at[0]);
        bytes memory forIdx1 = _tsig(id, 5, 1, d.terms.at[0]);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.claimTranche(id, 0, d.terms.at[0], forIdx1);
        // A post-ok attestation cannot be used as a tranche proof.
        bytes memory postOk = _sig(verifierPk, id, 5, DealEscrow.Verdict.PostOk, d.terms.at[0]);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.claimTranche(id, 0, d.terms.at[0], postOk);
    }

    // ---------- refunds ----------

    function test_failedRecheck_afterFirstTranche_refundsRemainder_noFee() public {
        uint256 id = _createT(_terms(USDC, 300e6, kol, "k", 3), 0);
        _live(id, 7);
        _payTranche(id, 0); // 150 released
        vm.warp(block.timestamp + 5 days);
        uint64 at = uint64(block.timestamp);
        uint256 bal = IERC20(USDC).balanceOf(funder);
        uint256 tre = IERC20(USDC).balanceOf(treasury);
        escrow.refundOnFail(id, at, _sig(verifierPk, id, 7, DealEscrow.Verdict.Fail, at));
        DealEscrow.Deal memory d = escrow.getDeal(id);
        assertEq(IERC20(USDC).balanceOf(funder) - bal, 150e6, "unreleased back");
        assertEq(IERC20(USDC).balanceOf(treasury), tre, "no fee on refund");
        assertEq(IERC20(USDC).balanceOf(kol), 150e6 - (150e6 * 250) / 10_000, "paid tranche stays paid");
        assertEq(IERC20(USDC).balanceOf(d.container), 0);
        assertEq(uint8(d.status), uint8(DealEscrow.Status.Refunded));
        assertEq(escrow.reservedOkb(), 0, "unused OKB reserve freed");
    }

    function test_refundOnFail_beforeAcceptance_reverts() public {
        uint256 id = _create(100e6);
        vm.warp(block.timestamp + 1 hours);
        _live(id, 7);
        uint64 at = uint64(block.timestamp - 1);
        bytes memory s = _sig(verifierPk, id, 7, DealEscrow.Verdict.Fail, at);
        vm.expectRevert(DealEscrow.TooEarly.selector);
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

    function test_timeout_unclaimedTranche_graceThenRefundsRemainder() public {
        uint256 id = _createT(_terms(USDC, 200e6, kol, "k", 2), 0); // 60/40
        _live(id, 9);
        _payTranche(id, 0);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.terms.at[1] + escrow.CLAIM_GRACE());
        vm.expectRevert(DealEscrow.TooEarly.selector);
        escrow.refundTimeout(id);
        vm.warp(d.terms.at[1] + escrow.CLAIM_GRACE() + 1);
        uint256 bal = IERC20(USDC).balanceOf(funder);
        escrow.refundTimeout(id);
        assertEq(IERC20(USDC).balanceOf(funder) - bal, 80e6);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    function test_lowGas_cannotSkipReceipt() public {
        uint256 id = _create(200e6);
        DealEscrow.Deal memory d = escrow.getDeal(id);
        vm.warp(d.terms.postBy + escrow.POST_GRACE() + 1);
        (bool ok, bytes memory ret) = address(escrow).call{gas: 300_000}(abi.encodeCall(DealEscrow.refundTimeout, (id)));
        assertFalse(ok);
        assertEq(bytes4(ret), DealEscrow.LowGas.selector);
        escrow.refundTimeout(id);
        assertEq(uint8(escrow.getDeal(id).status), uint8(DealEscrow.Status.Refunded));
    }

    // ---------- open slots ----------

    function _openCampaign(uint256 n) internal returns (uint256 first, uint256 cid) {
        first = _createT(_terms(USDC, 50e6, address(0), "", 1), 0);
        cid = escrow.getDeal(first).campaignId;
        for (uint256 i = 1; i < n; i++) _createT(_terms(USDC, 50e6, address(0), "", 1), cid);
    }

    function test_claimSlot_bindsWalletAndHandle_noMoneyMoves() public {
        (uint256 id,) = _openCampaign(2);
        address c = escrow.getDeal(id).container;
        vm.prank(kol);
        escrow.claimSlot(id, "devbrief");
        DealEscrow.Deal memory d = escrow.getDeal(id);
        assertEq(d.terms.kol, kol);
        assertEq(d.terms.handle, "devbrief");
        assertEq(d.claimedAt, block.timestamp);
        assertEq(IERC20(USDC).balanceOf(c), 50e6, "funds stay in container");
        _live(id, 11);
        _payTranche(id, 0);
        assertEq(IERC20(USDC).balanceOf(kol), 50e6 - (50e6 * 250) / 10_000);
    }

    function test_claimSlot_onePerWallet_onePerHandle() public {
        (uint256 a,) = _openCampaign(3);
        vm.prank(kol);
        escrow.claimSlot(a, "devbrief");
        vm.prank(kol);
        vm.expectRevert(DealEscrow.SlotTaken.selector);
        escrow.claimSlot(a + 1, "otherhandle"); // same wallet
        vm.prank(kol2);
        vm.expectRevert(DealEscrow.SlotTaken.selector);
        escrow.claimSlot(a + 1, "devbrief"); // same handle
        vm.prank(kol2);
        vm.expectRevert(DealEscrow.SlotTaken.selector);
        escrow.claimSlot(a, "kol2"); // slot already claimed and not lapsed
        vm.prank(kol2);
        vm.expectRevert(DealEscrow.BadHandle.selector);
        escrow.claimSlot(a + 1, "Has Space");
        vm.prank(kol2);
        escrow.claimSlot(a + 1, "kol2");
        vm.prank(funder);
        vm.expectRevert(DealEscrow.NotKol.selector);
        escrow.claimSlot(a + 2, "funderself");
    }

    function test_claim_lapsesAfter72h_slotReopens() public {
        DealEscrow.Terms memory t = _terms(USDC, 50e6, address(0), "", 1);
        t.postBy = uint64(block.timestamp + 10 days);
        t.at[0] = uint64(block.timestamp + 11 days);
        uint256 a = _createT(t, 0);
        vm.prank(kol);
        escrow.claimSlot(a, "devbrief");
        vm.expectRevert(DealEscrow.TooEarly.selector);
        escrow.reopenLapsed(a);
        // A late post cannot be accepted after the claim lapsed.
        vm.warp(block.timestamp + escrow.SLOT_TTL() + 1);
        uint64 at = uint64(block.timestamp);
        bytes memory s = _sig(verifierPk, a, 3, DealEscrow.Verdict.PostOk, at);
        vm.prank(kol);
        vm.expectRevert(DealEscrow.TooLate.selector);
        escrow.submitPost(a, 3, at, s);
        // Another creator takes it over directly; the old binding is released.
        vm.prank(kol2);
        escrow.claimSlot(a, "kol2");
        assertEq(escrow.getDeal(a).terms.kol, kol2);
        assertEq(escrow.walletSlot(escrow.getDeal(a).campaignId, kol), 0);
    }

    function test_reopenLapsed_byAnyone() public {
        (uint256 a, uint256 cid) = _openCampaign(1);
        vm.prank(kol);
        escrow.claimSlot(a, "devbrief");
        vm.warp(block.timestamp + escrow.SLOT_TTL() + 1);
        vm.prank(makeAddr("anyone"));
        escrow.reopenLapsed(a);
        DealEscrow.Deal memory d = escrow.getDeal(a);
        assertEq(d.terms.kol, address(0));
        assertEq(bytes(d.terms.handle).length, 0);
        assertEq(escrow.handleSlot(cid, keccak256("devbrief")), 0);
    }

    function test_projectRevokes_beforePostOnly() public {
        (uint256 a,) = _openCampaign(2);
        vm.prank(kol);
        escrow.claimSlot(a, "devbrief");
        vm.prank(kol2);
        vm.expectRevert(DealEscrow.NotFunder.selector);
        escrow.revokeClaim(a);
        vm.prank(funder);
        escrow.revokeClaim(a);
        assertEq(escrow.getDeal(a).terms.kol, address(0));
        // After a post is accepted the claim can no longer be revoked.
        vm.prank(kol);
        escrow.claimSlot(a + 1, "devbrief");
        _live(a + 1, 4);
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadStatus.selector);
        escrow.revokeClaim(a + 1);
    }

    function test_openSlot_unclaimed_refundsAfterDeadline() public {
        (uint256 a,) = _openCampaign(1);
        vm.warp(escrow.getDeal(a).terms.postBy + escrow.POST_GRACE() + 1);
        uint256 bal = IERC20(USDC).balanceOf(funder);
        escrow.refundTimeout(a);
        assertEq(IERC20(USDC).balanceOf(funder) - bal, 50e6);
    }

    function test_preassigned_countsTowardCampaignLimit() public {
        uint256 a = _createT(_terms(USDC, 50e6, kol, "devbrief", 1), 0);
        uint256 cid = escrow.getDeal(a).campaignId;
        uint256 b = _createT(_terms(USDC, 50e6, address(0), "", 1), cid);
        vm.prank(kol);
        vm.expectRevert(DealEscrow.SlotTaken.selector);
        escrow.claimSlot(b, "another");
        vm.prank(funder);
        vm.expectRevert(DealEscrow.BadStatus.selector);
        escrow.revokeClaim(a); // pre-assigned is not an open slot
    }

    // ---------- signatures, access, safety ----------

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
        escrow.submitPost(b, 1, at, forA);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.submitPost(a, 2, at, forA);
        vm.stopPrank();
        _live(a, 1);
        uint64 t0 = escrow.getDeal(a).terms.at[0];
        vm.warp(t0);
        bytes memory trancheForB = _tsig(b, 1, 0, t0);
        vm.expectRevert(DealEscrow.BadSignature.selector);
        escrow.claimTranche(a, 0, t0, trancheForB);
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
        uint256 id = _createT(_terms(address(evil), 1e18), 0);
        _live(id, 5);
        uint64 t0 = escrow.getDeal(id).terms.at[0];
        vm.warp(t0 + 1 hours);
        evil.arm(escrow, id);
        escrow.claimTranche(id, 0, t0, _tsig(id, 5, 0, t0));
        assertFalse(evil.reentered(), "reentry must fail");
        assertEq(bytes4(evil.lastError()), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(evil.balanceOf(kol), 1e18 - (1e18 * 250) / 10_000);
    }

    function test_pause_blocksNewDeals_notRefunds() public {
        uint256 id = _create(100e6);
        escrow.pause();
        DealEscrow.Terms memory t = _terms(USDC, 1e6);
        uint256 fee = escrow.setupFee(1);
        vm.prank(funder);
        vm.expectRevert();
        escrow.createDeal{value: fee}(t, 0);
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
