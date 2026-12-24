// GET /api/chain/summary?window=3600|86400: indexer position and per-curve numbers for the window
// (default 86400). Field names (trades24h, ...) are kept for any window; `window` is echoed.
// `list`: every curve of the current factory (newest 500, then listTruncated: true) with the latest
// indexed r / s and verified buyer count, so the home renders before any chain read (W-T16).
// Short anonymous CDN cache (10 s plus at most 5 s of aggregate reuse): its indexedBlock is the client's data version for the other endpoints.
//
// POST /api/chain/summary (no body): on-demand catch-up (STATUS 결정 47). Indexes at most one range
// (9,000 blocks, 8 s budget), at most once per 20 s across all callers (claim on the cursor row);
// otherwise just answers the current position. 200 {indexedBlock, ran}, 503 on failure, no-store.
// The same run then indexes one range of the L1 offerings (W-T33, W-T40: every L1 factory, own cursor).
import {publishSummary, snapshotAnswer} from "../_lib/summarySnapshot.js";
import {badRequest, chainGet} from "../_lib/chainApi.js";
import {claimPoke, curveList, ensureSchema, getSql, LIST_MAX, readState, summary} from "../_lib/db.js";
import {cors, forbiddenOrigin, json} from "../_lib/http.js";
import {indexOnce, POKE_INDEX_OPTS} from "../_lib/indexer.js";
import {cronDeps, l1Deps} from "../_lib/cronDeps.js";
import {indexL1Once, withL1} from "../_lib/indexerL1.js";
import {handlePoke} from "../_lib/poke.js";
import {ADDR_V3} from "../../src/contracts/addressesV3.js";

export const SUMMARY_WINDOWS = [3600, 86_400] as const;
export type SummaryWindow = (typeof SUMMARY_WINDOWS)[number];

/** `window` query value -> seconds; null for anything but the allowed values (omitted = 86400). */
export function parseWindow(raw: string | null): SummaryWindow | null {
    if (raw === null) return 86_400;
    return SUMMARY_WINDOWS.find((w) => String(w) === raw) ?? null;
}

export const maxDuration = 15;

// One slot per fixed window in this deployment (single factory and DB). Never key by
// arbitrary client v, store requests, or retain the list of creators. Check the actual
// cursor on every origin hit. Concurrent reads share work, failures evict their own slot.
type Aggregate = {block: string; expires: number; rows: ReturnType<typeof summary>};
const aggregates = new Map<SummaryWindow, Aggregate>();

function publicRows(sql: Parameters<typeof summary>[0], window: SummaryWindow, block: string | null) {
    const now = Date.now();
    const existing = aggregates.get(window);
    if (existing && existing.block === block && now < existing.expires) return existing.rows;
    const rows = summary(sql, Math.floor(now / 1000) - window, ADDR_V3.curveFactory);
    if (block === null) {
        aggregates.delete(window);
        return rows;
    }
    const entry = {block, expires: now + 5_000, rows};
    aggregates.set(window, entry);
    rows.catch(() => {
        if (aggregates.get(window) === entry) aggregates.delete(window);
    });
    return rows;
}

const h = chainGet("summary", {
    params: ["window"],
    cache: "s-maxage=10, must-revalidate",
    beforeSql: async (params) => {
        const window = parseWindow(params.get("window"));
        return window === null ? badRequest : snapshotAnswer(window, params.get("v"));
    },
}, async (sql, params) => {
    const window = parseWindow(params.get("window"));
    if (window === null) return badRequest;
    const stateRead = readState(sql);
    const [state, rows, all] = await Promise.all([
        stateRead,
        stateRead.then(({indexedBlock}) => publicRows(sql, window, indexedBlock)),
        curveList(sql, ADDR_V3.curveFactory),
    ]);
    const curves: Record<string, Omit<(typeof rows)[number], "curve">> = {};
    for (const {curve, ...rest} of rows) curves[curve] = rest;
    const listTruncated = all.length > LIST_MAX;
    const list = listTruncated ? all.slice(0, LIST_MAX) : all;
    return {status: 200, body: {indexedBlock: state.indexedBlock, indexedTs: state.indexedTs, window, curves, list, ...(listTruncated ? {listTruncated: true} : {})}};
});
export const GET = h.GET;
export const OPTIONS = h.OPTIONS;

export async function POST(request: Request): Promise<Response> {
    const c = cors(request);
    if (!c.allowed) return forbiddenOrigin({...c, headers: {...c.headers, "Cache-Control": "no-store"}});
    const noStore = {...c.headers, "Cache-Control": "no-store"};
    try {
        const sql = getSql();
        const r = await handlePoke({
            claim: (now) => claimPoke(sql, now),
            ensureSchema: () => ensureSchema(sql),
            // L0 then the L1 offerings (W-T33); an L1 failure is logged, L0's answer stands
            index: () => withL1(() => indexOnce(cronDeps(sql), POKE_INDEX_OPTS), () => indexL1Once(l1Deps(sql), POKE_INDEX_OPTS)),
            indexedBlock: async () => (await readState(sql)).indexedBlock,
            nowMs: () => Date.now(),
        });
        if (r.ran) await publishSummary(sql);
        return json(200, r, noStore);
    } catch (e) {
        console.error("chain/summary POST (catch-up) failed", e);
        return json(503, {error: "unavailable"}, noStore);
    }
}
