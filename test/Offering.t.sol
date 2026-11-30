// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IOffering} from "../src/interfaces/IOffering.sol";
import {IPrimaryMarket} from "../src/interfaces/IPrimaryMarket.sol";
import {Offering} from "../src/Offering.sol";
import {MembershipToken} from "../src/MembershipToken.sol";
import {MapaePool} from "../src/MapaePool.sol";
import {OfferingTestBase} from "./utils/OfferingTestBase.sol";

contract OfferingUnitTest is OfferingTestBase {
    Offering internal offering; // mode B default

    address internal fan1 = makeAddr("fan1");
    address internal fan2 = makeAddr("fan2");

    function setUp() public override {
        super.setUp();
        offering = newOffering(IOffering.RefundMode.Partial);
    }

    // ------------------------------------------------------------------
    // Constructor / duration band (기획 v4.5)
    // ------------------------------------------------------------------

    function test_Constructor_Derivations() public view {
        assertEq(offering.qSale(), RAISE * 1e18 / PRICE); // 100 tokens
        assertEq(offering.lpTokenBps(), 900); // c 1500 × f 6000 / 10000 (l = c×f)
        assertEq(offering.cBps(), 1500);
        assertEq(offering.creatorTokenBps(), 2500);
        assertEq(offering.freezeWindow(), 2 hours);
        assertEq(address(offering.token().offering()), address(offering));
        assertEq(offering.token().minter(), address(offering));
    }

    function test_Duration_ExactBoundsAllowed() public {
        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.deadline = block.timestamp + 12 hours; // exactly MIN
        new Offering(p);
        p.deadline = block.timestamp + 48 hours; // exactly MAX
        new Offering(p);
    }

    function test_Duration_OutOfBandReverts() public {
        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.deadline = block.timestamp + 12 hours - 1;
        vm.expectRevert(IOffering.InvalidDuration.selector);
        new Offering(p);
        p.deadline = block.timestamp + 48 hours + 1;
        vm.expectRevert(IOffering.InvalidDuration.selector);
        new Offering(p);
    }

    function test_Constructor_FBpsBand() public {
        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.fBps = 4999;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.fBps = 7001;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        // 7000 is inside the nominal band but breaks Σ shares ≤ 100%
        // (70 + 25 + 5 + 10.5 = 110.5%) — must revert.
        p.fBps = 7000;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.fBps = 6000;
        new Offering(p); // 60 + 25 + 5 + 9 = 99% ✓
    }

    function test_Constructor_CBpsAndCreatorTokenBpsBands() public {
        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.cBps = 1499;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.cBps = 3001;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.cBps = 1500;
        p.creatorTokenBps = 1499;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.creatorTokenBps = 3001;
        vm.expectRevert(IOffering.InvalidConfig.selector);
        new Offering(p);
        p.creatorTokenBps = 1500;
        new Offering(p); // both at band minimum: 60 + 15 + 5 + 9 = 89% ✓
    }

    // ------------------------------------------------------------------
    // commit
    // ------------------------------------------------------------------

    function test_Commit_HappyPath() public {
        commitAs(offering, fan1, 50_000e18);
        assertEq(offering.committed(fan1), 50_000e18);
        assertEq(offering.totalCommitted(), 50_000e18);
        assertEq(krw.balanceOf(address(offering)), 50_000e18);
    }

    function test_Commit_EmitsEvent() public {
        dojang.setVerified(fan1, true);
        vm.startPrank(fan1);
        krw.faucet(50_000e18);
        krw.approve(address(offering), 50_000e18);
        vm.expectEmit(true, false, false, true);
        emit IOffering.Committed(fan1, 50_000e18, 50_000e18);
        offering.commit(50_000e18);
        vm.stopPrank();
    }

    function test_Commit_RevertUnverified() public {
        vm.startPrank(fan1);
        krw.faucet(50_000e18);
        krw.approve(address(offering), 50_000e18);
        vm.expectRevert(abi.encodeWithSelector(IOffering.NotVerified.selector, fan1));
        offering.commit(50_000e18);
        vm.stopPrank();
    }

    /// 불변식 8: the issuer wallet can never commit to its own offering.
    function test_Commit_RevertCreator() public {
        dojang.setVerified(creator, true);
        vm.startPrank(creator);
        krw.faucet(50_000e18);
        krw.approve(address(offering), 50_000e18);
        vm.expectRevert(IOffering.IssuerCannotCommit.selector);
        offering.commit(50_000e18);
        vm.stopPrank();
    }

    function test_Commit_RevertBelowMinCommit() public {
        dojang.setVerified(fan1, true);
        vm.startPrank(fan1);
        krw.faucet(MIN_COMMIT);
        krw.approve(address(offering), MIN_COMMIT);
        vm.expectRevert(abi.encodeWithSelector(IOffering.BelowMinCommit.selector, MIN_COMMIT - 1, MIN_COMMIT));
        offering.commit(MIN_COMMIT - 1);
        // exactly minCommit passes
        offering.commit(MIN_COMMIT);
        // top-ups below minCommit are fine once the first commit cleared it
        krw.faucet(1);
        krw.approve(address(offering), 1);
        offering.commit(1);
        vm.stopPrank();
    }

    /// 불변식 3: cumulative commits per wallet can never exceed L.
    function test_Commit_RevertOverWalletLimit() public {
        commitAs(offering, fan1, WALLET_LIMIT); // exactly L: ok
        vm.startPrank(fan1);
        krw.faucet(1);
        krw.approve(address(offering), 1);
        vm.expectRevert(
            abi.encodeWithSelector(IOffering.OverWalletLimit.selector, fan1, WALLET_LIMIT + 1, WALLET_LIMIT)
        );
        offering.commit(1);
        vm.stopPrank();
    }

    function test_Commit_AllowedDuringFreeze_RevertAfterDeadline() public {
        dojang.setVerified(fan1, true);
        vm.startPrank(fan1);
        krw.faucet(100_000e18);
        krw.approve(address(offering), 100_000e18);
        // freeze window blocks cancels only — commits stay open until deadline
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline - 1 hours);
        offering.commit(50_000e18);
        assertEq(uint8(offering.phase()), uint8(IPrimaryMarket.Phase.Frozen));
        vm.warp(deadline);
        vm.expectRevert(IOffering.DeadlinePassed.selector);
        offering.commit(50_000e18);
        vm.stopPrank();
    }

    function test_Commit_RevertZeroAmount() public {
        dojang.setVerified(fan1, true);
        vm.prank(fan1);
        vm.expectRevert(IOffering.ZeroAmount.selector);
        offering.commit(0);
    }

    // ------------------------------------------------------------------
    // cancel — freeze boundary is exactly deadline − 2h
    // ------------------------------------------------------------------

    function test_Cancel_HappyPath() public {
        commitAs(offering, fan1, 50_000e18);
        vm.prank(fan1);
        offering.cancel(20_000e18);
        assertEq(offering.committed(fan1), 30_000e18);
        assertEq(offering.totalCommitted(), 30_000e18);
        assertEq(krw.balanceOf(fan1), 20_000e18);
    }

    function test_Cancel_FreezeBoundary() public {
        commitAs(offering, fan1, 50_000e18);
        (,, uint256 deadline,,,) = offering.params();
        // one second before the freeze: allowed
        vm.warp(deadline - 2 hours - 1);
        vm.prank(fan1);
        offering.cancel(10_000e18);
        // exactly at deadline − 2h: frozen
        vm.warp(deadline - 2 hours);
        vm.prank(fan1);
        vm.expectRevert(IOffering.CommitFrozen.selector);
        offering.cancel(10_000e18);
    }

    function test_Cancel_RevertOverCommitted() public {
        commitAs(offering, fan1, 50_000e18);
        vm.prank(fan1);
        vm.expectRevert(abi.encodeWithSelector(IOffering.ExceedsCommitted.selector, 50_001e18, 50_000e18));
        offering.cancel(50_001e18);
    }

    /// A1: cancel must leave 0 or ≥ minCommit — dust residues would inflate
    /// the equal-share participant count (에어드랍 헌터 완화책 우회 차단).
    function test_Cancel_ResidualBoundary() public {
        commitAs(offering, fan1, 50_000e18);
        vm.startPrank(fan1);
        // residue exactly minCommit: allowed
        offering.cancel(50_000e18 - MIN_COMMIT);
        assertEq(offering.committed(fan1), MIN_COMMIT);
        // residue minCommit − 1: rejected
        vm.expectRevert(abi.encodeWithSelector(IOffering.ResidualBelowMinCommit.selector, MIN_COMMIT - 1, MIN_COMMIT));
        offering.cancel(1);
        // full cancel: allowed
        offering.cancel(MIN_COMMIT);
        assertEq(offering.committed(fan1), 0);
        vm.stopPrank();
    }

    /// A1: the 1-wei-residue dust wallet attack is dead.
    function test_Cancel_DustWalletAttackBlocked() public {
        commitAs(offering, fan1, MIN_COMMIT);
        vm.prank(fan1);
        vm.expectRevert(abi.encodeWithSelector(IOffering.ResidualBelowMinCommit.selector, 1, MIN_COMMIT));
        offering.cancel(MIN_COMMIT - 1);
    }

    // ------------------------------------------------------------------
    // A2: settle never underflows anywhere inside the parameter bands
    // ------------------------------------------------------------------

    /// Post-v1.0 polish: reserve-boundary fuzz — settle must succeed without
    /// underflow across the bands INCLUDING combos where the share sum is
    /// EXACTLY 100% (reserve → 0). forceBoundary steers onto sum == BPS; when
    /// the fuzzed (f, c) can't reach it inside the creator band, it pins the
    /// known exact combo f=6000, c=2500 (lp=1500), ct=2000 → 10,000 bps.
    function testFuzz_SettleReserveNeverUnderflows(
        uint16 fBps,
        uint16 cBps,
        uint16 ctBps,
        uint256 totalSold,
        bool forceBoundary
    ) public {
        fBps = uint16(bound(fBps, 5000, 7000));
        cBps = uint16(bound(cBps, 1500, 3000));
        uint256 lpBps = uint256(cBps) * fBps / 10_000;
        if (forceBoundary) {
            int256 exact = int256(10_000) - int256(uint256(fBps)) - int256(lpBps);
            if (exact < 1500 || exact > 3000) {
                (fBps, cBps, lpBps, exact) = (6000, 2500, 1500, 2500);
            }
            ctBps = uint16(uint256(exact));
        } else {
            ctBps = uint16(bound(ctBps, 1500, 3000));
        }

        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.fBps = fBps;
        p.cBps = cBps;
        p.creatorTokenBps = ctBps;
        p.walletLimit = RAISE;

        if (uint256(fBps) + ctBps + lpBps > 10_000) {
            vm.expectRevert(IOffering.InvalidConfig.selector);
            new Offering(p);
            return;
        }
        Offering o = new Offering(p);
        commitAs(o, fan1, RAISE);
        totalSold = bound(totalSold, 1, o.qSale());
        uint256 totalRaised = totalSold * PRICE / 1e18;
        vm.warp(p.deadline);
        // The assert: settle completes (no reserve underflow revert) with every
        // share accounted for — Σ balances == S' even at the exact-100% edge.
        bytes32 seedHash = lockAndRevealSeed(o);
        o.settle(leafFor(fan1, totalSold, RAISE - totalRaised), totalSold, totalRaised, seedHash);

        MembershipToken token = o.token();
        uint256 supply = totalSold * 10_000 / fBps;
        address poolAddr = address(o.pool());
        uint256 poolTokens = poolAddr == address(0) ? 0 : token.balanceOf(poolAddr);
        // v3 decision 21: remainder + LP-seed surplus burned; platform/reserve hold none.
        assertEq(token.balanceOf(platform) + token.balanceOf(reserve), 0);
        assertEq(token.balanceOf(address(o)) + token.balanceOf(creatorVesting) + poolTokens, token.totalSupply());
        assertEq(token.totalSupply(), totalSold + supply * ctBps / 10_000 + poolTokens);
        assertLe(token.totalSupply(), supply);
    }

    /// Fuzz every (fBps, cBps, creatorTokenBps, totalSold) combination in the
    /// bands: feasible combos must settle with exact share accounting; combos
    /// breaking Σ shares ≤ 100% must be rejected at construction.
    function testFuzz_SettleFeasibleAcrossBands(uint16 fBps, uint16 cBps, uint16 ctBps, uint256 totalSold) public {
        fBps = uint16(bound(fBps, 5000, 7000));
        cBps = uint16(bound(cBps, 1500, 3000));
        ctBps = uint16(bound(ctBps, 1500, 3000));

        IOffering.OfferingParams memory p = defaultParams(IOffering.RefundMode.Partial);
        p.fBps = fBps;
        p.cBps = cBps;
        p.creatorTokenBps = ctBps;
        p.walletLimit = RAISE; // let one fan cover any totalSold
        uint256 lpBps = uint256(cBps) * fBps / 10_000;

        if (uint256(fBps) + ctBps + lpBps > 10_000) {
            vm.expectRevert(IOffering.InvalidConfig.selector);
            new Offering(p);
            return;
        }
        Offering o = new Offering(p);

        commitAs(o, fan1, RAISE);
        totalSold = bound(totalSold, 1, o.qSale());
        uint256 totalRaised = totalSold * PRICE / 1e18;
        vm.warp(p.deadline);
        bytes32 seedHash = lockAndRevealSeed(o);
        o.settle(leafFor(fan1, totalSold, RAISE - totalRaised), totalSold, totalRaised, seedHash);

        // No underflow anywhere and every share accounted for: Σ balances == S'
        // (the LP share now sits in the pool; unlisted dust cases have pool 0).
        MembershipToken token = o.token();
        uint256 supply = totalSold * 10_000 / fBps;
        address poolAddr = address(o.pool());
        uint256 poolTokens = poolAddr == address(0) ? 0 : token.balanceOf(poolAddr);
        uint256 poolKrw = poolAddr == address(0) ? 0 : krw.balanceOf(poolAddr);
        // v3 decision 21: remainder + LP-seed surplus burned; platform/reserve hold none.
        assertEq(token.balanceOf(platform) + token.balanceOf(reserve), 0);
        assertEq(token.balanceOf(address(o)) + token.balanceOf(creatorVesting) + poolTokens, token.totalSupply());
        assertEq(token.totalSupply(), totalSold + supply * ctBps / 10_000 + poolTokens);
        assertLe(token.totalSupply(), supply);
        // Proceeds fully distributed: creator + platform + pool seed == totalRaised.
        assertEq(krw.balanceOf(creator) + poolKrw + krw.balanceOf(platform), totalRaised);
        // At-par listing: whenever a pool exists, spot ≈ P (1e-6 rel tolerance
        // for the krwSeed floor on odd prices).
        if (poolAddr != address(0)) {
            assertApproxEqRel(MapaePool(poolAddr).spotPrice(), PRICE, 1e12);
        }
    }

    // ------------------------------------------------------------------
    // settle — authority, timing, sanity checks (D2)
    // ------------------------------------------------------------------

    function _warpPastDeadline() internal {
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline);
    }

    function test_Settle_RevertNonOwner() public {
        commitAs(offering, fan1, 100_000e18);
        _warpPastDeadline();
        vm.prank(fan1);
        vm.expectRevert(abi.encodeWithSelector(IOffering.NotSettleAuthority.selector, fan1));
        offering.settle(bytes32(0), 1e18, 0, bytes32(0));
    }

    function test_Settle_RevertBeforeDeadline() public {
        commitAs(offering, fan1, 100_000e18);
        vm.expectRevert(IOffering.DeadlineNotReached.selector);
        offering.settle(bytes32(0), 1e18, 0, bytes32(0));
    }

    function test_Settle_SanityChecks() public {
        commitAs(offering, fan1, 100_000e18); // affords 10 tokens
        _warpPastDeadline();
        bytes32 seedHash = lockAndRevealSeed(offering);
        // totalSold == 0
        vm.expectRevert(IOffering.SettleSanityFailed.selector);
        offering.settle(bytes32(0), 0, 0, seedHash);
        // totalSold > qSale
        uint256 overSold = offering.qSale() + 1;
        vm.expectRevert(IOffering.SettleSanityFailed.selector);
        offering.settle(bytes32(0), overSold, 0, seedHash);
        // totalRaised > totalCommitted
        vm.expectRevert(IOffering.SettleSanityFailed.selector);
        offering.settle(bytes32(0), 10e18, 100_000e18 + 1, seedHash);
        // totalRaised > totalSold × P (raised must be coverable by sold tokens)
        vm.expectRevert(IOffering.SettleSanityFailed.selector);
        offering.settle(bytes32(0), 1e18, 10_001e18, seedHash);
    }

    function test_Settle_RevertDouble() public {
        commitAs(offering, fan1, 100_000e18);
        _warpPastDeadline();
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(fan1, 10e18, 0), 10e18, 100_000e18, seedHash);
        vm.expectRevert(abi.encodeWithSelector(IOffering.InvalidPhase.selector, IPrimaryMarket.Phase.Settled));
        offering.settle(bytes32(0), 10e18, 100_000e18, bytes32(0));
    }

    /// D4: atomic settlement — mint, burn unsold, distribute, enable transfers, pay proceeds.
    function test_Settle_DistributionAndProceeds() public {
        commitAs(offering, fan1, 300_000e18); // affords 30 tokens
        _warpPastDeadline();

        uint256 totalSold = 30e18;
        uint256 totalRaised = 300_000e18;
        bytes32 seedHash = lockAndRevealSeed(offering);
        vm.expectEmit(false, false, false, true);
        emit IOffering.UnsoldBurned(70e18); // qSale 100 − sold 30
        offering.settle(leafFor(fan1, totalSold, 0), totalSold, totalRaised, seedHash);

        MembershipToken token = offering.token();
        // S' = 30 / 0.6 = 50 tokens; creator 25% = 12.5, LP 9% = 4.5 (seeded into
        // the pool). v3 decision 21: remainder = 50 − 30 − 12.5 − 4.5 = 3 is burned
        // (no platform token, no reserve) → 47 circulate.
        assertEq(token.totalSupply(), 47e18);
        assertEq(token.balanceOf(address(offering)), 30e18);
        assertEq(token.balanceOf(creatorVesting), 12.5e18);
        assertEq(token.balanceOf(platform), 0);
        assertEq(token.balanceOf(reserve), 0);
        // mint authority permanently revoked (불변식 5)
        assertEq(token.minter(), address(0));
        assertTrue(token.transfersEnabled());
        // D8 at-par listing: pool seeded with LP share, spot == P exactly
        MapaePool pool = offering.pool();
        assertEq(token.balanceOf(address(pool)), 4.5e18);
        assertEq(krw.balanceOf(address(pool)), 45_000e18);
        assertEq(pool.spotPrice(), PRICE);
        // LP shares permanently at 0xdEaD (불변식 7)
        assertEq(pool.balanceOf(pool.DEAD()), pool.totalSupply());
        assertEq(token.pool(), address(pool));
        // proceeds: platform offering fee 0% (L1 preset, decision 59), LP 15% seeded,
        // creator = remainder = totalRaised - krwSeed.
        assertEq(krw.balanceOf(creator), 255_000e18);
        assertEq(krw.balanceOf(platform), 0);
        assertEq(krw.balanceOf(address(offering)), 0); // raised == committed, nothing left
        assertEq(uint8(offering.phase()), uint8(IPrimaryMarket.Phase.Settled));
    }

    /// Mode A cannot settle under target — it must go down the refund path.
    function test_Settle_ModeA_RevertUnderTarget() public {
        Offering modeA = newOffering(IOffering.RefundMode.AllOrNothing);
        commitAs(modeA, fan1, 100_000e18); // << R
        (,, uint256 deadline,,,) = modeA.params();
        vm.warp(deadline);
        vm.expectRevert(IOffering.TargetNotReached.selector);
        modeA.settle(bytes32(0), 10e18, 100_000e18, bytes32(0));
    }

    // ------------------------------------------------------------------
    // claim — proofs, double claim, accounting caps (D2)
    // ------------------------------------------------------------------

    function _settleSingle(uint256 alloc, uint256 refundAmt) internal returns (uint256 totalSold) {
        commitAs(offering, fan1, 300_000e18);
        _warpPastDeadline();
        totalSold = 30e18;
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(fan1, alloc, refundAmt), totalSold, 300_000e18 - refundAmt, seedHash);
    }

    function test_Claim_RevertBeforeSettle() public {
        vm.prank(fan1);
        vm.expectRevert(IOffering.NotSettled.selector);
        offering.claim(1e18, 0, new bytes32[](0));
    }

    function test_Claim_HappyPathWithRefund() public {
        _settleSingle(29e18, 10_000e18); // raised 290k, 10k refundable
        vm.prank(fan1);
        offering.claim(29e18, 10_000e18, new bytes32[](0));
        assertEq(offering.token().balanceOf(fan1), 29e18);
        assertEq(krw.balanceOf(fan1), 10_000e18);
        assertTrue(offering.hasClaimed(fan1));
    }

    function test_Claim_RevertInvalidProof() public {
        _settleSingle(30e18, 0);
        vm.prank(fan1);
        vm.expectRevert(IOffering.InvalidProof.selector);
        offering.claim(31e18, 0, new bytes32[](0)); // wrong leaf values
    }

    function test_Claim_RevertDouble() public {
        _settleSingle(30e18, 0);
        vm.startPrank(fan1);
        offering.claim(30e18, 0, new bytes32[](0));
        vm.expectRevert(abi.encodeWithSelector(IOffering.AlreadyClaimed.selector, fan1));
        offering.claim(30e18, 0, new bytes32[](0));
        vm.stopPrank();
    }

    /// C1: a manipulated single-wallet root now trips the per-wallet bound before the D2 cap.
    function test_Claim_TokenCapBlocksManipulatedRoot() public {
        commitAs(offering, fan1, 300_000e18);
        _warpPastDeadline();
        uint256 totalSold = 30e18;
        // Malicious root allocates totalSold + 1 to fan1: cost + refund > committed.
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(fan1, totalSold + 1, 0), totalSold, 300_000e18, seedHash);
        vm.prank(fan1);
        vm.expectRevert(IOffering.LeafMismatch.selector);
        offering.claim(totalSold + 1, 0, new bytes32[](0));
    }

    /// C1: a refund above the wallet's own residual trips the per-wallet bound before the D2 cap.
    function test_Claim_RefundCapBlocksManipulatedRoot() public {
        commitAs(offering, fan1, 300_000e18);
        _warpPastDeadline();
        // raised 290k -> only 10k legitimately refundable; root claims 10k + 1
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(fan1, 29e18, 10_000e18 + 1), 29e18, 290_000e18, seedHash);
        vm.prank(fan1);
        vm.expectRevert(IOffering.LeafMismatch.selector);
        offering.claim(29e18, 10_000e18 + 1, new bytes32[](0));
    }

    /// @dev Two-leaf OZ tree: root = commutative keccak of the sorted pair, proof for one leaf = [other].
    function _pairRoot(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }

    function _one(bytes32 x) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = x;
    }

    /// D2 token cap still live: every leaf satisfies the per-wallet bound, but settle's
    /// totalSold_ is below Σ allocation, so the second claim must hit AccountingCapExceeded.
    function test_Claim_TokenCapStillBindsAcrossWallets() public {
        commitAs(offering, fan1, 300_000e18);
        commitAs(offering, fan2, 200_000e18);
        _warpPastDeadline();
        bytes32 l1 = leafFor(fan1, 30e18, 0);
        bytes32 l2 = leafFor(fan2, 20e18, 0);
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(_pairRoot(l1, l2), 49e18, 490_000e18, seedHash);

        vm.prank(fan1);
        offering.claim(30e18, 0, _one(l2));
        vm.prank(fan2);
        vm.expectRevert(IOffering.AccountingCapExceeded.selector);
        offering.claim(20e18, 0, _one(l1));
    }

    /// D2 refund cap still live: per-wallet bound holds for each leaf, but settle's totalRaised_
    /// leaves less refundable than Σ refund, so the second claim must hit AccountingCapExceeded.
    function test_Claim_RefundCapStillBindsAcrossWallets() public {
        commitAs(offering, fan1, 300_000e18);
        commitAs(offering, fan2, 200_000e18);
        _warpPastDeadline();
        bytes32 l1 = leafFor(fan1, 29e18, 10_000e18);
        bytes32 l2 = leafFor(fan2, 20e18, 0);
        // refundable = 500k - 495k = 5k < 10k
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(_pairRoot(l1, l2), 50e18, 495_000e18, seedHash);

        vm.prank(fan2);
        offering.claim(20e18, 0, _one(l1));
        vm.prank(fan1);
        vm.expectRevert(IOffering.AccountingCapExceeded.selector);
        offering.claim(29e18, 10_000e18, _one(l2));
    }

    // ------------------------------------------------------------------
    // claim: per-wallet bound (audit C1)
    // ------------------------------------------------------------------

    /// C1 repro: a root naming a non-participant used to drain totalCommitted and qSale.
    function test_Claim_NonParticipantCannotClaim() public {
        address attacker = makeAddr("attacker");
        commitAs(offering, fan1, 300_000e18);
        commitAs(offering, fan2, 200_000e18);
        _warpPastDeadline();
        uint256 qSale = offering.qSale();
        uint256 totalCommitted = offering.totalCommitted();
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(attacker, qSale, totalCommitted), qSale, 0, seedHash);

        vm.prank(attacker);
        vm.expectRevert(IOffering.NothingToClaim.selector);
        offering.claim(qSale, totalCommitted, new bytes32[](0));
        assertEq(krw.balanceOf(address(offering)), totalCommitted);
        assertEq(offering.token().balanceOf(attacker), 0);
    }

    function test_Claim_LeafMustMatchCommit_Over() public {
        _settleSingle(30e18, 1); // 300,000 + 1 > 300,000
        vm.prank(fan1);
        vm.expectRevert(IOffering.LeafMismatch.selector);
        offering.claim(30e18, 1, new bytes32[](0));
    }

    function test_Claim_LeafMustMatchCommit_Under() public {
        _settleSingle(29e18, 0); // 290,000 + 0 < 300,000
        vm.prank(fan1);
        vm.expectRevert(IOffering.LeafMismatch.selector);
        offering.claim(29e18, 0, new bytes32[](0));
    }

    function test_Claim_ExactSplitPasses() public {
        _settleSingle(29e18, 10_000e18);
        uint256 krwBefore = krw.balanceOf(address(offering));
        vm.prank(fan1);
        offering.claim(29e18, 10_000e18, new bytes32[](0));
        assertEq(offering.token().balanceOf(fan1), 29e18);
        assertEq(krw.balanceOf(fan1), 10_000e18);
        assertEq(krw.balanceOf(address(offering)), krwBefore - 10_000e18);
        assertEq(offering.committed(fan1), 300_000e18); // snapshot kept for re-verification
    }

    /// Any leaf built the allocate.js way (refund = committed - floor(allocation * P / 1e18)) passes.
    function testFuzz_Claim_AllocateJsLeafAlwaysPasses(uint256 committed_, uint256 allocation) public {
        committed_ = bound(committed_, MIN_COMMIT, WALLET_LIMIT);
        uint256 maxAlloc = committed_ * 1e18 / PRICE;
        if (maxAlloc > offering.qSale()) maxAlloc = offering.qSale();
        allocation = bound(allocation, 0, maxAlloc);
        uint256 cost = allocation * PRICE / 1e18;
        uint256 refundAmt = committed_ - cost;

        commitAs(offering, fan1, committed_);
        _warpPastDeadline();
        uint256 totalSold = allocation == 0 ? 1 : allocation;
        bytes32 seedHash = lockAndRevealSeed(offering);
        offering.settle(leafFor(fan1, allocation, refundAmt), totalSold, cost, seedHash);

        vm.prank(fan1);
        offering.claim(allocation, refundAmt, new bytes32[](0));
        assertEq(offering.token().balanceOf(fan1), allocation);
        assertEq(krw.balanceOf(fan1), refundAmt);
    }

    // ------------------------------------------------------------------
    // refund paths (D3)
    // ------------------------------------------------------------------

    function test_EnableRefunds_ModeA_UnderTarget() public {
        Offering modeA = newOffering(IOffering.RefundMode.AllOrNothing);
        commitAs(modeA, fan1, 100_000e18);
        (,, uint256 deadline,,,) = modeA.params();

        // before deadline: no
        vm.expectRevert(IOffering.DeadlineNotReached.selector);
        modeA.enableRefunds();

        vm.warp(deadline);
        vm.prank(fan2); // anyone can call
        modeA.enableRefunds();
        assertEq(uint8(modeA.phase()), uint8(IPrimaryMarket.Phase.Refunding));

        // full pull refund
        vm.prank(fan1);
        modeA.refund();
        assertEq(krw.balanceOf(fan1), 100_000e18);
        assertEq(modeA.committed(fan1), 0);

        // double refund
        vm.prank(fan1);
        vm.expectRevert(IOffering.NothingToRefund.selector);
        modeA.refund();
    }

    function test_EnableRefunds_RevertWhenTargetMet() public {
        Offering modeA = newOffering(IOffering.RefundMode.AllOrNothing);
        // 4 wallets × 300k + 1 × 100k = 1.3M ≥ R
        commitAs(modeA, fan1, 300_000e18);
        commitAs(modeA, fan2, 300_000e18);
        commitAs(modeA, makeAddr("fan3"), 300_000e18);
        commitAs(modeA, makeAddr("fan4"), 100_000e18);
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(IOffering.TargetReached.selector);
        modeA.enableRefunds();
    }

    function test_EnableRefunds_RevertModeB() public {
        commitAs(offering, fan1, 100_000e18);
        _warpPastDeadline();
        vm.expectRevert(IOffering.RefundNotAvailable.selector);
        offering.enableRefunds();
    }

    function test_EmergencyRefund_TimeoutBoundary() public {
        commitAs(offering, fan1, 100_000e18);
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline + 7 days - 1);
        vm.expectRevert(IOffering.SettleTimeoutNotReached.selector);
        offering.emergencyRefund();
        vm.warp(deadline + 7 days);
        vm.prank(fan2); // anyone
        offering.emergencyRefund();
        vm.prank(fan1);
        offering.refund();
        assertEq(krw.balanceOf(fan1), 100_000e18);
    }

    function test_EmergencyRefund_BlocksLateSettle() public {
        commitAs(offering, fan1, 300_000e18);
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline + 7 days);
        offering.emergencyRefund();
        vm.expectRevert(abi.encodeWithSelector(IOffering.InvalidPhase.selector, IPrimaryMarket.Phase.Refunding));
        offering.settle(leafFor(fan1, 30e18, 0), 30e18, 300_000e18, bytes32(0));
    }

    function test_Refund_RevertWhenNotRefunding() public {
        commitAs(offering, fan1, 100_000e18);
        vm.prank(fan1);
        vm.expectRevert(IOffering.RefundNotAvailable.selector);
        offering.refund();
    }

    // ------------------------------------------------------------------
    // phase()
    // ------------------------------------------------------------------

    function test_PhaseProgression() public {
        assertEq(uint8(offering.phase()), uint8(IPrimaryMarket.Phase.Open));
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline - 2 hours);
        assertEq(uint8(offering.phase()), uint8(IPrimaryMarket.Phase.Frozen));
        vm.warp(deadline + 1);
        assertEq(uint8(offering.phase()), uint8(IPrimaryMarket.Phase.Frozen)); // awaiting settle
    }

    // ------------------------------------------------------------------
    // fuzz: 불변식 3 — committed(w) ≤ L under arbitrary commit sequences
    // ------------------------------------------------------------------

    function testFuzz_WalletLimitNeverExceeded(uint256 a, uint256 b, uint256 c) public {
        a = bound(a, MIN_COMMIT, WALLET_LIMIT);
        b = bound(b, 1, WALLET_LIMIT);
        c = bound(c, 1, WALLET_LIMIT);
        commitAs(offering, fan1, a);
        uint256[2] memory tops = [b, c];
        for (uint256 i = 0; i < 2; i++) {
            vm.startPrank(fan1);
            krw.faucet(tops[i]);
            krw.approve(address(offering), tops[i]);
            if (offering.committed(fan1) + tops[i] > WALLET_LIMIT) {
                vm.expectRevert(
                    abi.encodeWithSelector(
                        IOffering.OverWalletLimit.selector, fan1, offering.committed(fan1) + tops[i], WALLET_LIMIT
                    )
                );
                offering.commit(tops[i]);
            } else {
                offering.commit(tops[i]);
            }
            vm.stopPrank();
        }
        assertLe(offering.committed(fan1), WALLET_LIMIT);
    }
}
