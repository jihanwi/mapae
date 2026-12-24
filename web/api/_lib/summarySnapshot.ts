// Optional two-stage rollout. "build" seeds Blob while GET still reads SQL.
// "serve" makes GET independent of Neon, including cold starts and storage failures.
// Never publish from previews. The public store can be shared across environments.
import {decodeSnapshot, encodeSnapshot, MAX_SNAPSHOT_BYTES} from "./summaryEnvelope.js";
import {SUMMARY_MINUTES, timing} from "./summaryCadence.js";
import {get, head, put} from "@vercel/blob";
import {ADDR_V3} from "../../src/contracts/addressesV3.js";
import {curveList, INDEXER_STATE_ID, LIST_MAX, readState, summary, type Sql, type SummaryRow, type ListRow} from "./db.js";

const factory = ADDR_V3.curveFactory;
const path = `chain/production/summary-v2-${INDEXER_STATE_ID}-${factory}.bin`;
export const MAX_AGE_MS = (SUMMARY_MINUTES + 3) * 60_000;
const mode = () => process.env.VERCEL_ENV === "production" ? process.env.MAPAE_SUMMARY_SNAPSHOT : undefined;

function byCurve(rows: SummaryRow[]) {
    return Object.fromEntries(rows.map(({curve, trades24h, traders24h, volume24h, volume24hExDev, lastTradeTs, lastPriceWad, refPriceWad}) =>
        [curve, {trades24h, traders24h, volume24h, volume24hExDev, lastTradeTs, lastPriceWad, refPriceWad}]));
}

function publicList(all: ListRow[]) {
    // Explicit allowlist of the existing public factory listing, including the
    // on-chain creator address. No account/profile or waitlist lookup.
    return all.slice(0, LIST_MAX).map(({curve, token, dev, quote, virtualQuote, name, symbol, createdTs, priorityUntil,
        startTime, verifiedOnly, pool, r, s, verifiedBuyers}) => ({curve, token, dev, quote, virtualQuote, name, symbol,
        createdTs, priorityUntil, startTime, verifiedOnly, pool, r, s, verifiedBuyers}));
}

async function build(sql: Sql) {
    const generatedAt = Date.now();
    const {indexedBlock, indexedTs} = await readState(sql);
    if (indexedBlock === null) throw new Error("missing cursor");
    const clock = timing(SUMMARY_MINUTES, generatedAt, indexedTs);
    if (!clock || generatedAt >= clock.expiresAt) throw new Error("index behind");
    const now = Math.floor(generatedAt / 1000);
    const [hour, day, all] = await Promise.all([
        summary(sql, now - 3600, factory), summary(sql, now - 86400, factory), curveList(sql, factory),
    ]);
    // Never publish a mixture of two index revisions.
    if ((await readState(sql)).indexedBlock !== indexedBlock) throw new Error("cursor advanced");
    const list = publicList(all);
    return {generatedAt, indexedBlock, indexedTs, list, listTruncated: all.length > LIST_MAX,
        windows: {3600: byCurve(hour), 86400: byCurve(day)}};
}
type Snapshot = Awaited<ReturnType<typeof build>>;

async function read(forPublication = false) {
    // CDN compression can turn a strong validator into W/"...". Request the
    // stored representation for CAS; never strip a weak prefix or skip ifMatch.
    const result = await get(path, {access: "public", ...(forPublication ? {headers: {"accept-encoding": "identity"}} : {}), abortSignal: AbortSignal.timeout(3000)});
    if (!result) return null;
    if (result.statusCode !== 200) throw new Error("snapshot read failed");
    if (result.blob.size > MAX_SNAPSHOT_BYTES) throw new Error("oversized snapshot");
    const data: Snapshot = await decodeSnapshot(new Response(result.stream));
    return {data, etag: result.blob.etag};
}

export async function publishSummary(sql: Sql) {
    if (mode() !== "build" && mode() !== "serve") return undefined;
    let stage = "read-verify";
    try {
        const previous = await read(true);
        stage = "build";
        const next = await build(sql);
        if (previous && (BigInt(previous.data.indexedBlock) > BigInt(next.indexedBlock) ||
            Number(previous.data.indexedTs) > Number(next.indexedTs))) throw new Error("cursor regressed");
        // A concurrent cron/poke winner must not be overwritten by a slower writer.
        stage = "encode-sign";
        const body = await encodeSnapshot(next);
        // Bind the signed public bytes to the storage API revision. Never use
        // a newer HEAD to authorize an overwrite based on an older cached GET.
        let ifMatch: string | undefined;
        if (previous) {
            stage = "metadata";
            const meta = await head(path, {abortSignal: AbortSignal.timeout(3000)});
            const strong = (tag: string) => {
                if (typeof tag !== "string") throw new Error("missing strong revision");
                const match = /^(?:"([^"\s]+)"|([^"\s]+))$/.exec(tag);
                if (!match || tag.startsWith("W/")) throw new Error("missing strong revision");
                return match[1] ?? match[2];
            };
            if (meta.pathname !== path || strong(meta.etag) !== strong(previous.etag)) throw new Error("revision changed");
            if (previous.data.indexedBlock === next.indexedBlock && previous.data.indexedTs === next.indexedTs) {
                return {published: true, reused: true, bytes: meta.size, indexedBlock: next.indexedBlock, generatedAt: previous.data.generatedAt};
            }
            ifMatch = meta.etag;
        }
        stage = "put";
        await put(path, body, {
            access: "public", contentType: "application/octet-stream", cacheControlMaxAge: 60, addRandomSuffix: false,
            allowOverwrite: !!previous, ifMatch, abortSignal: AbortSignal.timeout(3000),
        });
        return {published: true, bytes: body.size, indexedBlock: next.indexedBlock, generatedAt: next.generatedAt};
    } catch (err) {
        // Indexing is already committed. Keep the last good revision until its hard cutoff.
        const reason = err instanceof Error && ["index behind", "missing cursor", "cursor advanced", "cursor regressed",
            "missing strong revision", "revision changed", "summary signing unavailable", "invalid snapshot",
            "summary exceeds transfer budget"].includes(err.message) ? err.message :
            err instanceof Error && ["TimeoutError", "AbortError", "BlobPreconditionFailedError", "BlobAccessError"].includes(err.name) ? err.name : "other";
        console.error("summary publication failed", {stage, reason});
        return {published: false};
    }
}

let pending: ReturnType<typeof read> | undefined;
export async function snapshotAnswer(window: 3600 | 86400, minBlock: string | null) {
    if (mode() !== "serve") return undefined;
    pending ??= read().catch(() => null).finally(() => { pending = undefined; });
    const data = (await pending)?.data;
    if (!data || !Number.isSafeInteger(data.generatedAt) || data.generatedAt > Date.now()
        || Date.now() - data.generatedAt >= MAX_AGE_MS || !/^\d+$/.test(data.indexedBlock)
        || (minBlock && BigInt(data.indexedBlock) < BigInt(minBlock))
        || !Array.isArray(data.list) || !data.windows?.[window]) {
        return {status: 503, body: {error: "unavailable"}};
    }
    const {indexedBlock, indexedTs, generatedAt, list, listTruncated} = data;
    const clock = timing(SUMMARY_MINUTES, generatedAt, indexedTs);
    if (!clock || Date.now() >= clock.expiresAt) return {status: 503, body: {error: "unavailable"}};
    // Repeat the projection on read so a different producer cannot add user
    // fields to a cached response by extending the stored rows.
    const curves = byCurve(Object.entries(data.windows[window]).map(([curve, row]) => ({...row, curve})));
    // Do not cache during grace or across the stale boundary.
    return {status: 200, noStore: Date.now() >= clock.staleAt - 10_000, body: {...clock, indexedBlock, indexedTs, generatedAt, window, curves, list: publicList(list),
        ...(listTruncated ? {listTruncated} : {})}};
}
