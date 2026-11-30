// Audit C3 (v3.5-L1+): the allocation seed is locked on-chain.
//   lockSeed()   anyone, after the deadline: seedBlock = block.number + SEED_DELAY
//   revealSeed() anyone, once block.number > seedBlock and while blockhash(seedBlock) is
//                readable (EVM window: 256 blocks): lockedSeed = blockhash(seedBlock)
//   settle(..., seed) reverts SeedMismatch unless seed == lockedSeed.
//
// seedStatus() turns the on-chain view (lockedSeed, seedBlock, latest block) into either the
// seed to feed allocate.js or a warning that says which call is needed next. A transaction sent
// now lands in block `latest + 1` or later, hence the bounds below.

export const BLOCKHASH_WINDOW = 256n;

/**
 * @param {{lockedSeed: string, seedBlock: bigint, latest: bigint}} s
 * @returns {{suggestedSeed: string|null, seedBlock: number|null, state: string, warning: string|null}}
 */
export function seedStatus({lockedSeed, seedBlock, latest}) {
    if (lockedSeed && BigInt(lockedSeed) !== 0n) {
        return {suggestedSeed: lockedSeed, seedBlock: Number(seedBlock), state: "revealed", warning: null};
    }
    const sb = seedBlock === 0n ? null : Number(seedBlock);
    const none = (state, warning) => ({suggestedSeed: null, seedBlock: sb, state, warning});
    if (seedBlock === 0n) {
        return none("unlocked", "seed not locked: call lockSeed() (anyone, after the deadline)");
    }
    if (latest < seedBlock) {
        return none("pending", `seedBlock ${seedBlock} not mined yet: wait ${seedBlock - latest} block(s), then call revealSeed()`);
    }
    if (latest < seedBlock + BLOCKHASH_WINDOW) {
        const left = seedBlock + BLOCKHASH_WINDOW - latest;
        return none("reveal", `call revealSeed() now (anyone): about ${left} block(s) left before blockhash(${seedBlock}) expires`);
    }
    return none("expired", `blockhash(${seedBlock}) expired unrevealed: call lockSeed() again, then revealSeed()`);
}
