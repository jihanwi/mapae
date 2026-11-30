// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {IOffering} from "../src/interfaces/IOffering.sol";
import {IPrimaryMarket} from "../src/interfaces/IPrimaryMarket.sol";
import {Offering} from "../src/Offering.sol";
import {OfferingTestBase} from "./utils/OfferingTestBase.sol";

/// @notice Audit C3: the allocation seed is locked on-chain to a future block hash
///         (lockSeed -> SEED_DELAY blocks -> revealSeed), and settle must use exactly that seed.
contract OfferingSeedTest is OfferingTestBase {
    Offering internal offering; // mode B

    address internal fan1 = makeAddr("fan1");
    address internal fan2 = makeAddr("fan2");
    address internal stranger = makeAddr("stranger");

    function setUp() public override {
        super.setUp();
        offering = newOffering(IOffering.RefundMode.Partial);
        commitAs(offering, fan1, 300_000e18);
    }

    function _warpToDeadline(Offering o) internal {
        vm.warp(o.deadline());
    }

    function _settle(bytes32 seed_) internal {
        offering.settle(leafFor(fan1, 30e18, 0), 30e18, 300_000e18, seed_);
    }

    /// @dev Plants a deterministic non-zero hash at seedBlock (forge returns 0 for unset hashes).
    function _plant(uint256 b) internal returns (bytes32 h) {
        h = keccak256(abi.encode("planted", b));
        vm.setBlockhash(b, h);
    }

    // ------------------------------------------------------------------
    // lockSeed
    // ------------------------------------------------------------------

    function test_LockSeed_RevertBeforeDeadline() public {
        vm.warp(offering.deadline() - 1);
        vm.expectRevert(IOffering.DeadlineNotReached.selector);
        offering.lockSeed();
    }

    function test_LockSeed_RevertAfterSettled() public {
        _warpToDeadline(offering);
        _settle(lockAndRevealSeed(offering));
        vm.expectRevert(abi.encodeWithSelector(IOffering.InvalidPhase.selector, IPrimaryMarket.Phase.Settled));
        offering.lockSeed();
    }

    function test_LockSeed_RevertAfterRefunding() public {
        vm.warp(offering.deadline() + offering.SETTLE_TIMEOUT());
        offering.emergencyRefund();
        vm.expectRevert(abi.encodeWithSelector(IOffering.InvalidPhase.selector, IPrimaryMarket.Phase.Refunding));
        offering.lockSeed();
    }

    function test_LockSeed_SetsSeedBlockAndEmits() public {
        _warpToDeadline(offering);
        assertEq(offering.SEED_DELAY(), 2);
        uint256 expected = block.number + 2;
        vm.expectEmit(address(offering));
        emit IOffering.SeedLocked(expected, stranger);
        vm.prank(stranger); // anyone, not only the settle authority
        offering.lockSeed();
        assertEq(offering.seedBlock(), expected);
        assertEq(offering.lockedSeed(), bytes32(0));
    }

    function test_LockSeed_RelockOnlyAfterWindow() public {
        _warpToDeadline(offering);
        offering.lockSeed();
        uint256 b = offering.seedBlock();

        vm.expectRevert(abi.encodeWithSelector(IOffering.SeedLockPending.selector, b));
        offering.lockSeed();

        vm.roll(b + 256); // blockhash(b) still readable
        vm.expectRevert(abi.encodeWithSelector(IOffering.SeedLockPending.selector, b));
        offering.lockSeed();

        vm.roll(b + 257); // window gone, never revealed
        offering.lockSeed();
        assertEq(offering.seedBlock(), b + 257 + 2);
        assertTrue(offering.seedBlock() != b);
    }

    function test_LockSeed_RevertAfterReveal() public {
        _warpToDeadline(offering);
        lockAndRevealSeed(offering);
        vm.expectRevert(IOffering.SeedAlreadyRevealed.selector);
        offering.lockSeed();
    }

    // ------------------------------------------------------------------
    // revealSeed
    // ------------------------------------------------------------------

    function test_RevealSeed_RevertBeforeLock() public {
        _warpToDeadline(offering);
        vm.expectRevert(IOffering.SeedNotReady.selector);
        offering.revealSeed();
    }

    function test_RevealSeed_RevertAtSeedBlock() public {
        _warpToDeadline(offering);
        offering.lockSeed();
        uint256 b = offering.seedBlock();
        vm.roll(b);
        vm.expectRevert(IOffering.SeedNotReady.selector);
        offering.revealSeed();
    }

    function test_RevealSeed_SucceedsOnceThenIdempotent() public {
        _warpToDeadline(offering);
        offering.lockSeed();
        uint256 b = offering.seedBlock();
        vm.roll(b + 1);
        bytes32 h = _plant(b);

        vm.recordLogs();
        vm.prank(stranger); // anyone
        assertEq(offering.revealSeed(), h);
        vm.prank(fan2);
        assertEq(offering.revealSeed(), h); // same value, no second event
        assertEq(offering.lockedSeed(), h);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 revealed;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(offering) && logs[i].topics[0] == IOffering.SeedRevealed.selector) {
                (uint256 lb, bytes32 ls) = abi.decode(logs[i].data, (uint256, bytes32));
                assertEq(lb, b);
                assertEq(ls, h);
                ++revealed;
            }
        }
        assertEq(revealed, 1);
    }

    function test_RevealSeed_RevertExpired() public {
        _warpToDeadline(offering);
        offering.lockSeed();
        uint256 b = offering.seedBlock();
        vm.roll(b + 257); // blockhash(b) == 0 outside the 256-block window
        vm.expectRevert(IOffering.SeedExpired.selector);
        offering.revealSeed();
    }

    // ------------------------------------------------------------------
    // settle
    // ------------------------------------------------------------------

    function test_Settle_RevertWithoutLock() public {
        _warpToDeadline(offering);
        vm.expectRevert(IOffering.SeedNotReady.selector);
        _settle(bytes32(uint256(42)));
    }

    function test_Settle_RevertSeedMismatch() public {
        _warpToDeadline(offering);
        bytes32 s = lockAndRevealSeed(offering);
        vm.expectRevert(IOffering.SeedMismatch.selector);
        _settle(bytes32(uint256(s) ^ 1));
    }

    function test_Settle_WithLockedSeed() public {
        _warpToDeadline(offering);
        bytes32 s = lockAndRevealSeed(offering);
        _settle(s);
        assertTrue(offering.settled());
        assertEq(offering.seed(), s);
        assertEq(offering.seed(), offering.lockedSeed());
    }

    /// settle reveals by itself when nobody called revealSeed inside the window.
    function test_Settle_RevealsInsideWindow() public {
        _warpToDeadline(offering);
        vm.prank(stranger);
        offering.lockSeed();
        uint256 b = offering.seedBlock();
        vm.roll(b + 100);
        bytes32 h = _plant(b);
        assertEq(offering.lockedSeed(), bytes32(0));

        vm.expectEmit(address(offering));
        emit IOffering.SeedRevealed(b, h);
        _settle(h);
        assertEq(offering.lockedSeed(), h);
        assertEq(offering.seed(), h);
    }

    // ------------------------------------------------------------------
    // refund paths stay open after a seed lock
    // ------------------------------------------------------------------

    function test_EmergencyRefund_WorksWithLockedSeed() public {
        _warpToDeadline(offering);
        lockAndRevealSeed(offering);
        vm.warp(offering.deadline() + offering.SETTLE_TIMEOUT());
        vm.prank(stranger);
        offering.emergencyRefund();
        vm.prank(fan1);
        offering.refund();
        assertEq(krw.balanceOf(fan1), 300_000e18);
    }

    function test_EmergencyRefund_WorksWithPendingLock() public {
        _warpToDeadline(offering);
        offering.lockSeed(); // locked, never revealed
        vm.warp(offering.deadline() + offering.SETTLE_TIMEOUT());
        offering.emergencyRefund();
        vm.prank(fan1);
        offering.refund();
        assertEq(krw.balanceOf(fan1), 300_000e18);
    }

    function test_EnableRefunds_ModeAUnderTargetWithLockedSeed() public {
        Offering modeA = newOffering(IOffering.RefundMode.AllOrNothing);
        commitAs(modeA, fan2, 100_000e18);
        _warpToDeadline(modeA);
        lockAndRevealSeed(modeA);
        vm.prank(stranger);
        modeA.enableRefunds();
        assertEq(uint8(modeA.phase()), uint8(IPrimaryMarket.Phase.Refunding));
        vm.prank(fan2);
        modeA.refund();
        assertEq(krw.balanceOf(fan2), 100_000e18);
    }
}
