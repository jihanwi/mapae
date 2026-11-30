// Commit-snapshot builder — replays Committed/Cancelled events for an Offering
// and cross-checks every final balance against the committed(address) view.
// Also reports the allocation seed:
//   - v3.5-L1+ (audit C3): the on-chain locked seed (lockedSeed(), seedBlock()). If it is not
//     revealed yet, suggestedSeed is null and a warning says what to call next (seed.js).
//   - v3.4-L1 and older (lockedSeed() reverts): the hash of the first block at/after the
//     offering deadline (documented public rule → anyone can re-verify).
//
//   node snapshot.js --rpc <url> --offering <address> --from-block <block> --out snapshot.json
//
// --from-block is required: use the offering's creation block (OfferingCreated)
// or the factory's deployBlock from deployments/*.json. Reading only a recent
// window would silently drop earlier commitments.
//
// Output feeds allocate.js:
//   node allocate.js --snapshot snapshot.json --seed <suggestedSeed> \
//     --out allocations.json --foundry-out alloc.json

import {keccak256} from "ethereum-cryptography/keccak.js";
import {writeFileSync} from "node:fs";
import {splitRange} from "./ranges.js";
import {seedStatus} from "./seed.js";

const args = Object.fromEntries(
    process.argv.slice(2).reduce((acc, v, i, arr) => {
        if (v.startsWith("--")) acc.push([v.slice(2), arr[i + 1]]);
        return acc;
    }, [])
);
const USAGE = `usage: node snapshot.js --rpc <url> --offering <address> --from-block <block> [--out snapshot.json]
  --from-block  first block to read Committed/Cancelled from (required): the offering's
                creation block, or its factory's deployBlock in deployments/*.json`;
if (!args.rpc || !args.offering || !args["from-block"] || !/^\d+$/.test(args["from-block"])) {
    console.error(USAGE);
    process.exit(1);
}

let rpcId = 0;
async function rpc(method, params) {
    const res = await fetch(args.rpc, {
        method: "POST",
        headers: {"content-type": "application/json"},
        body: JSON.stringify({jsonrpc: "2.0", id: ++rpcId, method, params}),
    });
    const body = await res.json();
    if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
    return body.result;
}

function selector(sig) {
    return "0x" + Buffer.from(keccak256(Buffer.from(sig))).toString("hex").slice(0, 8);
}
function topic(sig) {
    return "0x" + Buffer.from(keccak256(Buffer.from(sig))).toString("hex");
}
async function callView(to, sig, argHex = "") {
    return await rpc("eth_call", [{to, data: selector(sig) + argHex}, "latest"]);
}

const offering = args.offering.toLowerCase();

// --- offering parameters ---
const price = BigInt(await callView(offering, "price()"));
const qSale = BigInt(await callView(offering, "qSale()"));
const deadline = BigInt(await callView(offering, "deadline()"));

// --- event replay: final committed = last `cumulative` per wallet ---
// Committed(address indexed participant, uint256 amount, uint256 cumulative)
// Cancelled(address indexed participant, uint256 amount, uint256 cumulative)
// GIWA's RPC refuses eth_getLogs ranges over 10,000 blocks: scan --from-block
// up to latest in 9,000-block windows (ranges.js).
const latestNum = BigInt(await rpc("eth_blockNumber", []));
const startBlock = BigInt(args["from-block"]);
const topics = [topic("Committed(address,uint256,uint256)"), topic("Cancelled(address,uint256,uint256)")];
const logs = [];
for (const [from, to] of splitRange(startBlock, latestNum)) {
    const chunk = await rpc("eth_getLogs", [
        {
            address: offering,
            fromBlock: "0x" + from.toString(16),
            toBlock: "0x" + to.toString(16),
            topics: [topics],
        },
    ]);
    logs.push(...chunk);
}
logs.sort((a, b) => {
    const d = Number(BigInt(a.blockNumber) - BigInt(b.blockNumber));
    return d !== 0 ? d : Number(BigInt(a.logIndex) - BigInt(b.logIndex));
});
const finalCommitted = new Map();
for (const log of logs) {
    const wallet = "0x" + log.topics[1].slice(26);
    const cumulative = BigInt("0x" + log.data.slice(2 + 64, 2 + 128)); // 2nd word
    finalCommitted.set(wallet, cumulative);
}

// --- cross-check every wallet against the committed(address) view ---
const participants = [];
for (const [wallet, cumulative] of finalCommitted) {
    const onChain = BigInt(await callView(offering, "committed(address)", wallet.slice(2).padStart(64, "0")));
    if (onChain !== cumulative) {
        throw new Error(`snapshot mismatch for ${wallet}: events say ${cumulative}, chain says ${onChain}`);
    }
    if (cumulative > 0n) participants.push({address: wallet, committed: cumulative.toString()});
}

// --- seed ---
// v3.5-L1+: lockedSeed() exists. Older offerings have no such function, so the call reverts.
async function tryLockedSeed() {
    try {
        const r = await callView(offering, "lockedSeed()");
        return r && r !== "0x" ? r : null;
    } catch (e) {
        if (/revert/i.test(String(e.message))) return null;
        throw e;
    }
}
let suggestedSeed = null;
let seedBlock = null;
const latest = await rpc("eth_getBlockByNumber", ["latest", false]);
const lockedSeed = await tryLockedSeed();
if (lockedSeed !== null) {
    const st = seedStatus({
        lockedSeed,
        seedBlock: BigInt(await callView(offering, "seedBlock()")),
        latest: BigInt(latest.number),
    });
    suggestedSeed = st.suggestedSeed;
    seedBlock = st.seedBlock;
    if (st.warning) console.warn(`seed: ${st.warning}`);
} else if (BigInt(latest.timestamp) >= deadline) {
    // pre-v3.5-L1 offering: hash of the first block with timestamp >= deadline
    let lo = 0n;
    let hi = BigInt(latest.number);
    while (lo < hi) {
        const mid = (lo + hi) / 2n;
        const b = await rpc("eth_getBlockByNumber", ["0x" + mid.toString(16), false]);
        if (BigInt(b.timestamp) >= deadline) hi = mid;
        else lo = mid + 1n;
    }
    const b = await rpc("eth_getBlockByNumber", ["0x" + lo.toString(16), false]);
    suggestedSeed = b.hash;
    seedBlock = Number(lo);
} else {
    console.warn("deadline not yet reached — no seed suggested (settle must wait)");
}

const out = {
    offering,
    price: price.toString(),
    qSale: qSale.toString(),
    deadline: deadline.toString(),
    participants,
    suggestedSeed,
    seedBlock,
};
const path = args.out ?? "snapshot.json";
writeFileSync(path, JSON.stringify(out, null, 2) + "\n");
console.log(`participants: ${participants.length}, total committed: ${participants.reduce((a, p) => a + BigInt(p.committed), 0n)}`);
console.log(`suggested seed: ${suggestedSeed} (block ${seedBlock})`);
console.log(`written to: ${path}`);
