// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IDojang} from "./IDojang.sol";
import {IFeeRouter} from "./IFeeRouter.sol";
import {IPrimaryMarket} from "./IPrimaryMarket.sol";
import {PoolFactory} from "../PoolFactory.sol";

/// @title IOffering
/// @notice Fixed-price single offering for a MembershipToken. No bonding curves,
///         no variable pricing. Allocation (equal share + weighted lottery) is
///         computed deterministically off-chain and committed on-chain as a
///         Merkle root; participants claim allocations/refunds pull-style.
/// @dev Settlement is atomic (D4): mint sold+unsold, burn unsold, distribute
///      token allocations, enable transfers, and distribute proceeds happen in
///      a single settle() call — there is no separate burnUnsold() step.
///      Inherits IPrimaryMarket (token/settlementToken/phase + the Phase enum);
///      the factory drives sales through that slot (Step 3).
interface IOffering is IPrimaryMarket {
    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @notice Behavior when the raise target R is not met.
    /// @dev AllOrNothing = mode A (full refund, no tokens issued),
    ///      Partial      = mode B (issue sold portion, burn unsold).
    enum RefundMode {
        AllOrNothing,
        Partial
    }

    /// @notice Token allocation recipients, injected at construction (D4).
    ///         creatorVesting is the Vesting contract from M4 on. The LP share
    ///         no longer has a recipient: it is seeded into the AMM pool at
    ///         settle with LP shares minted to 0xdEaD (D8).
    ///         v3 (decision 21): `platform` receives ONLY the quote-asset platform cut of the
    ///         proceeds — this address never receives the issued token. There is no reserve
    ///         recipient: the remainder share is burned at settle.
    struct AllocationRecipients {
        address creatorVesting;
        address platform;
    }

    /// @notice Full constructor configuration for an Offering.
    /// @dev Swap-fee split has two sources: platform + LP shares come from the
    ///      FeeRouter live (not overridable — invariant 7), while creator royalty
    ///      and burn are per-offering (creator sets them within a tier band; they
    ///      are snapshotted at construction, same principle as the offering fee).
    struct OfferingParams {
        IERC20 paymentToken;
        IDojang dojang;
        address creator;
        address platformOwner; // settle authority (Ownable owner) — always the platform ops wallet
        string tokenName;
        string tokenSymbol;
        uint256 price; // P: payment-token wei per 1e18 token wei
        uint256 raiseTarget; // R: payment-token wei
        uint256 minRaise; // hard floor: R < minRaise reverts, all tiers (invariant 5)
        uint256 deadline; // unix timestamp; duration band is tier-dependent
        uint256 walletLimit; // L: max cumulative commit per wallet (payment wei)
        uint256 minCommit; // minimum first commit (payment wei)
        uint16 fBps; // sale fraction of total supply, in bps (tier band)
        uint16 cBps; // LP share of proceeds, in bps; token side l = c × f
        uint16 creatorTokenBps; // creator (issuer) share of S', in bps (tier band)
        uint16 swapRoyaltyBps; // per-pool creator royalty (tier band; snapshot)
        uint16 swapBurnBps; // per-pool creator burn (tier band; snapshot)
        RefundMode refundMode;
        uint256 transferLockDuration; // optional post-settle transfer lock; 0 = none
        uint16 holdingCapBps; // optional per-wallet holding cap in bps of supply; 0 = none
        PoolFactory poolFactory; // deploys the AMM pool at settle (D8 at-par listing)
        IFeeRouter feeRouter; // tiered fee source (offering fee snapshot + pool swap fees)
        IFeeRouter.UtilityTier tier; // utility grade (gates + fee schedule)
        address mapaeFactory; // burner registry the pool consults for swapForBurn
        AllocationRecipients recipients;
        // decision 56: the issuer's share of the proceeds is split at settle into an upfront part
        // (proceedsUpfrontBps of it) and the rest, sent to `proceedsLock` (a ProceedsLock). A zero
        // proceedsLock pays the whole issuer share at settle (L0; the factory gives L1/L2 a lock).
        address proceedsLock;
        uint16 proceedsUpfrontBps;
        // decision 62 (v3.4-L1): asked at settle time for the settle-only address (the factory).
        // address(0): only the owner settles.
        address settlerRegistry;
    }

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    /// @notice Emitted when a participant deposits payment tokens.
    /// @param participant The committing wallet (Dojang-verified at commit time).
    /// @param amount Payment tokens deposited in this call.
    /// @param cumulative Participant's total committed after this call (<= L).
    event Committed(address indexed participant, uint256 amount, uint256 cumulative);

    /// @notice Emitted when a participant reduces their commitment (only until freeze).
    /// @param participant The cancelling wallet.
    /// @param amount Payment tokens returned in this call.
    /// @param cumulative Participant's total committed after this call.
    event Cancelled(address indexed participant, uint256 amount, uint256 cumulative);

    /// @notice Emitted when the allocation Merkle root is committed after the deadline.
    /// @param allocationRoot Merkle root of (participant, allocation, refundAmount) leaves.
    /// @param totalSold Token amount actually sold (== qSale unless mode B undersell).
    /// @param totalRaised Payment tokens corresponding to totalSold (Σ cost_i).
    /// @param seed Randomness seed used by the off-chain allocator (for public re-computation).
    event Settled(bytes32 indexed allocationRoot, uint256 totalSold, uint256 totalRaised, bytes32 seed);

    /// @notice Emitted when a participant claims their allocation (and any refund).
    /// @param participant The claiming wallet.
    /// @param allocation Membership tokens received.
    /// @param refundAmount Payment tokens refunded (excess over cost).
    event Claimed(address indexed participant, uint256 allocation, uint256 refundAmount);

    /// @notice Emitted when a participant withdraws their full deposit while Refunding.
    /// @param participant The refunded wallet.
    /// @param amount Payment tokens returned.
    event Refunded(address indexed participant, uint256 amount);

    /// @notice Emitted when unsold tokens are burned during settlement.
    /// @param amount Membership tokens burned.
    event UnsoldBurned(uint256 amount);

    /// @notice Remainder share (supply − sold − creator − LP) and LP-seed surplus burned at
    ///         settle (v3 decision 21: no reserve, no platform token).
    event RemainderBurned(uint256 amount);

    /// @notice Emitted when the AMM pool is seeded at settle (D8).
    /// @param pool The MapaePool created for this token.
    /// @param tokenSeed Membership tokens seeded (= krwSeed / P → spot price P).
    /// @param krwSeed Payment tokens seeded from the LP proceeds share.
    /// @param lpShares LP shares minted to 0xdEaD (permanently locked — 불변식 7).
    event Listed(address indexed pool, uint256 tokenSeed, uint256 krwSeed, uint256 lpShares);

    /// @notice Emitted when the offering enters Refunding.
    /// @param emergency False = mode A target missed (enableRefunds),
    ///                  true = settle timeout escape hatch (emergencyRefund).
    event RefundsEnabled(bool emergency);

    /// @notice Proceeds split at settle (decision 56): platform cut, the issuer's upfront part
    ///         and the part sent to the ProceedsLock (0 and address(0) when there is no lock).
    event ProceedsDistributed(uint256 platformProceeds, uint256 upfront, uint256 locked, address proceedsLock);

    /// @notice Audit C3: the allocation seed was locked to the hash of a future block.
    /// @param seedBlock Block whose hash becomes the seed.
    /// @param caller Whoever called lockSeed (anyone may).
    event SeedLocked(uint256 seedBlock, address indexed caller);

    /// @notice Audit C3: the locked seed was read from blockhash(seedBlock) and fixed.
    /// @param seedBlock Block whose hash is the seed.
    /// @param seed The seed the allocator must use (settle checks it).
    event SeedRevealed(uint256 seedBlock, bytes32 seed);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    /// @notice Caller does not hold a valid Dojang Verified Address attestation.
    error NotVerified(address account);
    /// @notice Commit would push the wallet's cumulative deposit above the per-wallet limit L.
    error OverWalletLimit(address account, uint256 attempted, uint256 limit);
    /// @notice Cancel rejected inside the freeze window (deadline − 2h onwards).
    error CommitFrozen();
    /// @notice L0 disables cancel entirely — 응모 = 확정 (invariant 3).
    error CancelDisabled();
    /// @notice The issuing creator's wallet cannot participate in its own offering.
    error IssuerCannotCommit();
    /// @notice Action requires the offering to be settled first.
    error NotSettled();
    /// @notice Action is not valid in the current phase.
    error InvalidPhase(Phase current);
    /// @notice First commit must reach the platform minimum.
    error BelowMinCommit(uint256 amount, uint256 minimum);
    /// @notice Merkle proof does not match the committed allocation root.
    error InvalidProof();
    /// @notice Participant has already claimed.
    error AlreadyClaimed(address account);
    /// @notice Refunds are only available while Refunding.
    error RefundNotAvailable();
    /// @notice Amount must be non-zero.
    error ZeroAmount();
    /// @notice Commits are closed once the deadline has passed.
    error DeadlinePassed();
    /// @notice Action requires the deadline to have passed.
    error DeadlineNotReached();
    /// @notice Offering duration must be within [MIN_DURATION, MAX_DURATION].
    error InvalidDuration();
    /// @notice Constructor parameter validation failed.
    error InvalidConfig();
    /// @notice Cancel amount exceeds the wallet's current commitment.
    error ExceedsCommitted(uint256 requested, uint256 current);
    /// @notice Cancel must leave either zero or at least minCommit — a dust
    ///         residue would inflate the equal-share participant count (A1).
    error ResidualBelowMinCommit(uint256 remaining, uint256 minimum);
    /// @notice Mode A settle requires the raise target to have been met.
    error TargetNotReached();
    /// @notice Mode A refunds require the raise target to have been missed.
    error TargetReached();
    /// @notice Emergency refund requires deadline + SETTLE_TIMEOUT to have passed.
    error SettleTimeoutNotReached();
    /// @notice Settle inputs failed on-chain sanity checks (D2).
    error SettleSanityFailed();
    /// @notice Claim would exceed the on-chain accounting caps (D2).
    error AccountingCapExceeded();
    /// @notice Caller has no commit in this offering, so there is nothing to claim.
    error NothingToClaim();
    /// @notice Claim leaf does not split the caller's commit exactly (refund + allocation × P ≠ committed).
    error LeafMismatch();
    /// @notice Caller has no deposit to refund.
    error NothingToRefund();
    /// @notice Decision 62: settle called by neither the owner nor the registry's settler.
    error NotSettleAuthority(address caller);
    /// @notice Audit C3: the seed is already revealed, it can no longer be re-locked.
    error SeedAlreadyRevealed();
    /// @notice Audit C3: a seed lock is still readable (within 256 blocks of seedBlock); reveal it instead.
    error SeedLockPending(uint256 seedBlock);
    /// @notice Audit C3: no seed lock yet, or seedBlock has not been mined yet.
    error SeedNotReady();
    /// @notice Audit C3: blockhash(seedBlock) is no longer readable (256-block window); call lockSeed again.
    error SeedExpired();
    /// @notice Audit C3: settle seed differs from the on-chain locked seed.
    error SeedMismatch();

    // ---------------------------------------------------------------------
    // Mutating functions
    // ---------------------------------------------------------------------

    /// @notice Deposit `amount` payment tokens toward the offering.
    /// @dev Allowed until the deadline (commits are NOT frozen — only cancels are).
    ///      Requires Dojang verification (snapshot at commit time), enforces
    ///      cumulative <= L and first-commit >= minCommit, and reverts for the
    ///      issuer's own wallet.
    function commit(uint256 amount) external;

    /// @notice Withdraw `amount` of a prior commitment.
    /// @dev Only allowed until 2 hours before the deadline (anti last-minute
    ///      mass-cancel abuse); reverts with CommitFrozen afterwards.
    function cancel(uint256 amount) external;

    /// @notice Commit the off-chain computed allocation and settle atomically (D4):
    ///         sanity-check inputs, mint sold+unsold+allocations, burn unsold,
    ///         enable transfers, and distribute proceeds (80/10/10).
    /// @param allocationRoot Merkle root of (participant, allocation, refundAmount) leaves.
    /// @param totalSold Token amount actually sold (Σ allocation_i).
    /// @param totalRaised Payment tokens kept for the raise (Σ cost_i).
    /// @param seed Randomness seed used by the allocator. Must equal the on-chain locked seed
    ///        (revealSeed(), which settle calls itself), else SeedMismatch.
    /// @dev Decision 62: callable by the owner or by the settler that `settlerRegistry` names at
    ///      call time; anyone else reverts NotSettleAuthority.
    function settle(bytes32 allocationRoot, uint256 totalSold, uint256 totalRaised, bytes32 seed) external;

    /// @notice Audit C3: after the deadline, lock the allocation seed to blockhash(block.number + SEED_DELAY).
    /// @dev Anyone may call. Reverts SeedAlreadyRevealed once revealed, and SeedLockPending while the
    ///      previous seedBlock is still within the 256-block blockhash window (re-lock only after expiry).
    function lockSeed() external;

    /// @notice Audit C3: fix lockedSeed = blockhash(seedBlock) once seedBlock is mined. Idempotent.
    /// @dev Anyone may call. Reverts SeedNotReady before seedBlock is mined, SeedExpired after the
    ///      256-block window (lockSeed again).
    function revealSeed() external returns (bytes32);

    /// @notice Claim allocated tokens plus any refund, pull-style, with a Merkle proof.
    /// @dev Leaf = keccak256(bytes.concat(keccak256(abi.encode(account, allocation,
    ///      refundAmount)))) — double-hashed (OZ MerkleProof standard).
    ///      Per-wallet bound: reverts NothingToClaim if the caller never committed, and
    ///      LeafMismatch unless refundAmount + floor(allocation × price / 1e18) == committed[caller].
    /// @param allocation Membership tokens allocated to the caller.
    /// @param refundAmount Payment tokens to refund to the caller.
    /// @param proof Merkle proof for the caller's leaf.
    function claim(uint256 allocation, uint256 refundAmount, bytes32[] calldata proof) external;

    /// @notice Mode A only: after the deadline, if totalCommitted < R, anyone can
    ///         switch the offering to Refunding (the fact is on-chain verifiable,
    ///         so no owner involvement is needed — D3).
    ///         v3.4-L1: an offering with no commitment at all may also do so in Partial mode.
    function enableRefunds() external;

    /// @notice Escape hatch (D3): if the owner has not settled within
    ///         SETTLE_TIMEOUT after the deadline, anyone can switch to Refunding.
    function emergencyRefund() external;

    /// @notice Withdraw the caller's full deposit while Refunding (pull-style).
    function refund() external;

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice The ERC-20 used for payment (injected; decimals never hardcoded).
    function paymentToken() external view returns (IERC20);

    /// @notice Current lifecycle phase (derived from time + settle/refund state).
    function phase() external view returns (Phase);

    /// @notice Cumulative committed amount for `account` (zeroed after refund()).
    function committed(address account) external view returns (uint256);

    /// @notice Whether `account` has already claimed.
    function hasClaimed(address account) external view returns (bool);

    /// @notice Sum of all outstanding commitments.
    function totalCommitted() external view returns (uint256);

    /// @notice Core offering parameters.
    function params()
        external
        view
        returns (
            uint256 price,
            uint256 raiseTarget,
            uint256 deadline,
            uint256 walletLimit,
            RefundMode refundMode,
            uint256 minCommit
        );

    /// @notice Tokens offered for sale: qSale = R × 1e18 / P (floor).
    function qSale() external view returns (uint256);

    /// @notice Cancel freeze window before the deadline (absolute, 2h).
    function freezeWindow() external view returns (uint256);
}
