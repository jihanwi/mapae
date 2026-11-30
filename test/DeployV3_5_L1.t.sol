// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IFeeRouter} from "../src/interfaces/IFeeRouter.sol";
import {IOffering} from "../src/interfaces/IOffering.sol";
import {MapaeFactory} from "../src/MapaeFactory.sol";
import {Offering} from "../src/Offering.sol";
import {DeployV3_4_L1} from "../script/DeployV3_4_L1.s.sol";
import {DeployV3_5_L1} from "../script/DeployV3_5_L1.s.sol";
import {DeployV3_4_L1Test} from "./DeployV3_4_L1.t.sol";

/// @notice C-T9: DeployV3_5_L1.deploy() on a local v3.1 + v3.2 + v3.2-L1 + v3.3-L1 + v3.4-L1 stack.
contract DeployV3_5_L1Test is DeployV3_4_L1Test {
    DeployV3_4_L1.Deployed internal l14;
    DeployV3_5_L1 internal script35;
    address internal owner35 = makeAddr("owner35");
    address internal settler35 = makeAddr("settler35");
    address internal creator35 = makeAddr("creator35");

    function setUp() public override {
        super.setUp();
        l14 = script34.deploy(deployer, _reused34(), owner34, settler34);
        script35 = new DeployV3_5_L1();
    }

    function _reused35() internal view returns (DeployV3_5_L1.Reused memory) {
        return DeployV3_5_L1.Reused({
            oldFactory: address(l14.factory),
            feeRouter: address(l13.feeRouter),
            dojangAnyOf: address(v32.dojang),
            mockKRW: address(v31.krw),
            poolFactory: address(v31.poolFactory),
            buybackVault: address(v31.buybackVault),
            proceedsLockDeployer: address(l1.proceedsLockDeployer),
            membershipTokenDeployer: v31.membershipTokenDeployer
        });
    }

    function _guide(MapaeFactory f) internal view returns (bytes memory) {
        (uint256 a, uint256 b, uint256 c, uint256 d, uint16 e, uint16 g) = f.guide();
        return abi.encode(a, b, c, d, e, g);
    }

    /// @dev Minimal L0 offering (guide bypassed, no proceeds lock), Partial refund mode so settle
    ///      reaches the seed check without commits.
    function _createL0(MapaeFactory f) internal returns (Offering) {
        vm.prank(v31.mockDojang.owner());
        v31.mockDojang.setVerified(creator35, true);
        MapaeFactory.CreateParams memory cp;
        cp.tokenName = "Seed Lock Check";
        cp.tokenSymbol = "SLC";
        cp.price = 10_000e18;
        cp.raiseTarget = f.minRaise();
        cp.deadline = block.timestamp + 2 hours;
        cp.walletLimit = cp.raiseTarget;
        cp.minCommit = 10_000e18;
        cp.fBps = 7000;
        cp.cBps = 2500;
        cp.creatorTokenBps = 500;
        cp.swapRoyaltyBps = 20;
        cp.swapBurnBps = 0;
        cp.tier = IFeeRouter.UtilityTier.L0;
        cp.refundMode = IOffering.RefundMode.Partial;
        cp.sponsorBurnBps = 1000;
        cp.vestingDuration = 120 days;
        cp.vestingCliff = 0;
        vm.prank(creator35);
        (address o,,) = f.createOffering(cp);
        return Offering(o);
    }

    function test_DeploysFactory_SettingsCopiedRouterReused() public override {
        DeployV3_5_L1.Deployed memory d = script35.deploy(deployer, _reused35(), owner35, settler35);
        MapaeFactory nf = d.factory;
        MapaeFactory old = l14.factory;
        assertEq(address(nf.feeRouter()), address(l13.feeRouter), "FeeRouter reused");
        assertEq(address(nf.dojang()), address(v32.dojang));
        assertEq(address(nf.paymentToken()), address(v31.krw));
        assertEq(address(nf.poolFactory()), address(v31.poolFactory));
        assertEq(address(nf.buybackVault()), address(v31.buybackVault));
        assertEq(address(nf.proceedsLockDeployer()), address(l1.proceedsLockDeployer));
        assertEq(nf.owner(), owner35);
        assertEq(nf.platformOwner(), owner35);
        assertEq(nf.settler(), settler35);
        assertEq(nf.allOfferings().length, 0);
        assertTrue(nf.isBurner(address(v31.buybackVault)));
        assertEq(_guide(nf), _guide(old));
        assertEq(nf.minRaise(), old.minRaise());
        assertEq(nf.feeRecipients(), old.feeRecipients());
        assertEq(abi.encode(nf.proceedsBand()), abi.encode(old.proceedsBand()));
        assertTrue(address(nf.offeringDeployer()) != address(old.offeringDeployer()), "offering deployer is new");
    }

    function test_NewOffering_HasSeedLockAndClaimBound() public {
        DeployV3_5_L1.Deployed memory d = script35.deploy(deployer, _reused35(), owner35, settler35);
        Offering o = _createL0(d.factory);
        assertEq(o.SEED_DELAY(), 2);
        assertEq(o.seedBlock(), 0);
        assertEq(o.lockedSeed(), bytes32(0));

        vm.warp(o.deadline());
        vm.prank(settler35);
        vm.expectRevert(IOffering.SeedNotReady.selector);
        o.settle(bytes32(uint256(1)), 1e18, 0, bytes32(0));

        // C1: a wallet that never committed cannot claim once settled with the locked seed
        o.lockSeed();
        vm.roll(o.seedBlock() + 1);
        vm.setBlockhash(o.seedBlock(), keccak256("v3.5-L1 seed"));
        bytes32 s = o.revealSeed();
        address stranger = makeAddr("stranger35");
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(stranger, uint256(1e18), uint256(0)))));
        vm.prank(settler35);
        o.settle(leaf, 1e18, 0, s);
        vm.prank(stranger);
        vm.expectRevert(IOffering.NothingToClaim.selector);
        o.claim(1e18, 0, new bytes32[](0));
    }

    function test_OldFactoryUntouched() public {
        MapaeFactory old = l14.factory;
        _createL0(old); // a live v3.4-L1 offering must stay listed
        address settlerBefore = old.settler();
        address routerBefore = address(old.feeRouter());
        bytes memory offeringsBefore = abi.encode(old.allOfferings());
        script35.deploy(deployer, _reused35(), owner35, settler35);
        assertEq(old.settler(), settlerBefore);
        assertEq(address(old.feeRouter()), routerBefore);
        assertEq(abi.encode(old.allOfferings()), offeringsBefore);
        assertEq(old.allOfferings().length, 1);
    }

    function test_ZeroSettlerAllowed() public override {
        DeployV3_5_L1.Deployed memory d = script35.deploy(deployer, _reused35(), owner35, address(0));
        assertEq(d.factory.settler(), address(0));
    }

    function test_StopsOnZeroOwner() public override {
        vm.expectRevert(bytes("DeployV3_5_L1: PLATFORM_OWNER is zero"));
        script35.deploy(deployer, _reused35(), address(0), settler35);
    }

    function test_StopsOnWrongRouter() public override {
        DeployV3_5_L1.Reused memory r = _reused35();
        r.feeRouter = address(v31.feeRouter);
        vm.expectRevert(bytes("DeployV3_5_L1: old factory FeeRouter"));
        script35.deploy(deployer, r, owner35, settler35);
    }
}
