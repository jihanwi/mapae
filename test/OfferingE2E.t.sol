// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IOffering} from "../src/interfaces/IOffering.sol";
import {Offering} from "../src/Offering.sol";
import {MembershipToken} from "../src/MembershipToken.sol";
import {MapaePool} from "../src/MapaePool.sol";
import {OfferingTestBase} from "./utils/OfferingTestBase.sol";

/// @notice End-to-end tests driven by fixtures produced by script/allocation
///         (genfixtures.js). Solidity and the JS allocator must agree on the
///         Merkle root, or every claim here fails.
contract OfferingE2ETest is OfferingTestBase {
    struct Fixture {
        bytes32 root;
        bytes32 seed;
        uint256 totalSold;
        uint256 totalRaised;
        address[] participants;
        uint256[] commits;
        uint256[] allocations;
        uint256[] refunds;
    }

    string internal json;

    function _loadFixture(string memory name) internal returns (Fixture memory f) {
        json = vm.readFile(string.concat("test/fixtures/", name, ".json"));
        f.root = vm.parseJsonBytes32(json, "$.root");
        f.seed = vm.parseJsonBytes32(json, "$.seed");
        f.totalSold = vm.parseJsonUint(json, "$.totalSold");
        f.totalRaised = vm.parseJsonUint(json, "$.totalRaised");
        f.participants = vm.parseJsonAddressArray(json, "$.participants");
        f.commits = vm.parseJsonUintArray(json, "$.commits");
        f.allocations = vm.parseJsonUintArray(json, "$.allocations");
        f.refunds = vm.parseJsonUintArray(json, "$.refunds");
    }

    function _proofOf(uint256 i) internal view returns (bytes32[] memory) {
        return vm.parseJsonBytes32Array(json, string.concat("$.proofs_", vm.toString(i)));
    }

    function _commitAll(Offering offering, Fixture memory f) internal {
        for (uint256 i = 0; i < f.participants.length; i++) {
            commitAs(offering, f.participants[i], f.commits[i]);
        }
    }

    function _claimAll(Offering offering, Fixture memory f) internal {
        for (uint256 i = 0; i < f.participants.length; i++) {
            vm.prank(f.participants[i]);
            offering.claim(f.allocations[i], f.refunds[i], _proofOf(i));
        }
    }

    /// Oversubscribed mode A: 1.1M committed vs R=1M. Equal share + weighted
    /// lottery (computed off-chain), full settle, everyone claims.
    function test_E2E_Oversubscribed_ModeA() public {
        Fixture memory f = _loadFixture("oversub");
        Offering offering = newOffering(IOffering.RefundMode.AllOrNothing);
        MembershipToken token = offering.token();

        _commitAll(offering, f);
        assertEq(offering.totalCommitted(), 1_100_000e18);

        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline);
        // fixture allocation was built from f.seed: plant it as blockhash(seedBlock)
        bytes32 seedHash = lockAndRevealSeed(offering, f.seed);
        offering.settle(f.root, f.totalSold, f.totalRaised, seedHash);

        assertEq(f.totalSold, offering.qSale()); // fully sold
        assertEq(offering.seed(), f.seed); // seed recorded for public re-computation

        _claimAll(offering, f);

        // Every allocation and refund landed exactly as the allocator computed.
        uint256 sumAlloc;
        uint256 sumRefund;
        for (uint256 i = 0; i < f.participants.length; i++) {
            assertEq(token.balanceOf(f.participants[i]), f.allocations[i]);
            assertEq(krw.balanceOf(f.participants[i]), f.refunds[i]);
            sumAlloc += f.allocations[i];
            sumRefund += f.refunds[i];
        }
        assertEq(sumAlloc, f.totalSold);
        assertEq(sumRefund, offering.totalCommitted() - f.totalRaised); // 100k excess refunded

        // Offering fully drained: all sold tokens claimed, all payment distributed.
        assertEq(token.balanceOf(address(offering)), 0);
        assertEq(krw.balanceOf(address(offering)), 0);

        // Proceeds: platform offering fee 0% (L1 preset, decision 59), LP 15% seeded into the pool
        // at par, creator = remainder + KRW seed rounding dust (10000 wei here —
        // never the platform). v5.2: fee moved from fixed 10% to FeeRouter L1.
        MapaePool poolA = offering.pool();
        assertEq(krw.balanceOf(address(poolA)), 149_999_999_999_999_999_990_000);
        assertEq(krw.balanceOf(creator), 850_000e18 + 10_000);
        assertEq(krw.balanceOf(platform), 0);
        assertEq(poolA.spotPrice(), PRICE); // 상장가 == 공모가
        assertEq(poolA.balanceOf(poolA.DEAD()), poolA.totalSupply()); // LP 영구 락업

        // v3 decision 21: S' = totalSold / 0.6, the 6% remainder (and LP-seed rounding surplus)
        // is burned at settle → circulating = sold + creator + pool seed; platform holds none.
        assertEq(token.totalSupply(), f.totalSold + token.balanceOf(creatorVesting) + token.balanceOf(address(poolA)));
        assertEq(token.balanceOf(platform), 0);
    }

    /// Undersubscribed mode B: 600k committed vs R=1M — sold portion issued,
    /// unsold burned at settle (불변식 10), zero refunds.
    function test_E2E_Undersubscribed_ModeB() public {
        Fixture memory f = _loadFixture("undersub");
        Offering offering = newOffering(IOffering.RefundMode.Partial);
        MembershipToken token = offering.token();

        _commitAll(offering, f);
        assertEq(offering.totalCommitted(), 600_000e18);

        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline);

        uint256 unsold = offering.qSale() - f.totalSold; // 40 tokens
        bytes32 seedHash = lockAndRevealSeed(offering, f.seed);
        vm.expectEmit(false, false, false, true);
        emit IOffering.UnsoldBurned(unsold);
        offering.settle(f.root, f.totalSold, f.totalRaised, seedHash);

        // S' = 60/0.6 = 100 tokens; unsold burned so it never circulates. v3 decision 21: the
        // 6% remainder (old platform 5 + reserve 1) is burned too → 94 tokens circulate.
        assertEq(token.totalSupply(), 94e18);
        assertEq(token.balanceOf(creatorVesting), 25e18);
        assertEq(token.balanceOf(address(offering.pool())), 9e18); // l = c×f = 9%, seeded
        assertEq(token.balanceOf(platform), 0);
        assertEq(token.balanceOf(reserve), 0);

        _claimAll(offering, f);

        for (uint256 i = 0; i < f.participants.length; i++) {
            assertEq(token.balanceOf(f.participants[i]), f.allocations[i]);
            assertEq(krw.balanceOf(f.participants[i]), 0); // no refunds in this fixture
        }

        // 불변식 10: after settle + all claims, no unsold residue anywhere.
        assertEq(token.balanceOf(address(offering)), 0);
        assertEq(krw.balanceOf(address(offering)), 0);

        // Proceeds of 600k: platform offering fee 0% (L1 preset, decision 59), LP 15% seeded at
        // par, creator remainder. v5.2: fee moved from fixed 10% to FeeRouter L1.
        MapaePool poolB = offering.pool();
        assertEq(krw.balanceOf(address(poolB)), 90_000e18);
        assertEq(krw.balanceOf(creator), 510_000e18);
        assertEq(krw.balanceOf(platform), 0);
        assertEq(poolB.spotPrice(), PRICE); // 상장가 == 공모가 (모드 B 미달에서도)
    }

    /// Mode A undersubscribed: target missed → refunds, zero supply (불변식 4).
    function test_E2E_Undersubscribed_ModeA_FullRefund() public {
        Fixture memory f = _loadFixture("undersub");
        Offering offering = newOffering(IOffering.RefundMode.AllOrNothing);

        _commitAll(offering, f);
        (,, uint256 deadline,,,) = offering.params();
        vm.warp(deadline);

        offering.enableRefunds(); // anyone; on-chain verifiable fact
        for (uint256 i = 0; i < f.participants.length; i++) {
            vm.prank(f.participants[i]);
            offering.refund();
            assertEq(krw.balanceOf(f.participants[i]), f.commits[i]); // full deposit back
        }
        assertEq(offering.token().totalSupply(), 0); // no tokens ever issued
        assertEq(krw.balanceOf(address(offering)), 0);
    }
}
