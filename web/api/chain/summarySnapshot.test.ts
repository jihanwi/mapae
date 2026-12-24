import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {decodeSnapshot, encodeSnapshot} from "../_lib/summaryEnvelope";
import {SUMMARY_MINUTES, timing} from "../_lib/summaryCadence";
import {MAX_AGE_MS, publishSummary} from "../_lib/summarySnapshot";
import {GET} from "./summary";
import type {Sql} from "../_lib/db";

const mock = vi.hoisted(() => ({get: vi.fn(), head: vi.fn(), put: vi.fn(), sql: vi.fn(), body: null as Blob | null, block: "123"}));
vi.mock("@vercel/blob", () => ({get: mock.get, head: mock.head, put: mock.put}));
vi.mock("../_lib/db.js", async (original) => ({...await original<typeof import("../_lib/db.js")>(), getSql: mock.sql}));

const query = vi.fn(async (sql: string) => {
    if (sql.includes("next_block")) return [{b: mock.block, ts: String(Math.floor(Date.now() / 1000))}];
    return [{curve: "a", trades24h: 7, points: 42, email: "exclude", cookie: "exclude"}];
});
const publish = () => publishSummary({query} as unknown as Sql);
const request = (suffix = "") => new Request("https://example.test/api/chain/summary" + suffix);
beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    vi.stubEnv("MAPAE_SUMMARY_SNAPSHOT", "serve");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("MAPAE_SUMMARY_SIGNING_KEY", "synthetic".repeat(5));
    mock.body = null;
    mock.block = "123";
    mock.get.mockImplementation(async () => mock.body ? {statusCode: 200, stream: mock.body, blob: {etag: "revision"}} : null);
    mock.head.mockImplementation(async (pathname: string) => ({pathname, etag: "revision"}));
    mock.put.mockImplementation(async (_: string, body: Blob) => { mock.body = body; });
    await publish();
});
afterEach(() => {
    expect(mock.sql).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it("publishes only public fields and conditionally replaces both windows", async () => {
    expect(query).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(await decodeSnapshot(new Response(mock.body)))).not.toMatch(/points|email|cookie|exclude/);
    expect(mock.put.mock.calls[0][2].allowOverwrite).toBe(false);
    mock.block = "124";
    await publish();
    expect(mock.put.mock.calls[1][2].ifMatch).toBe("revision");
    for (const window of [3600, 86400]) {
        const r = await GET(request("?window=" + window));
        expect(await r.json()).toMatchObject({indexedBlock: "124", window, curves: {a: {trades24h: 7}}});
    }
});
it("fails closed on storage failure, missing, expired or behind, then recovers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = async (suffix = "") => {
        const r = await GET(request(suffix));
        expect(r.status).toBe(503);
        expect(r.headers.get("cache-control")).toContain("no-store");
    };
    await failed("?v=124");
    mock.get.mockRejectedValueOnce(new Error("offline"));
    await failed();
    mock.get.mockResolvedValueOnce(null);
    await failed();
    vi.advanceTimersByTime(MAX_AGE_MS - 1);
    const last = await GET(request());
    expect(last.status).toBe(200);
    expect(last.headers.get("cache-control")).toContain("no-store");
    mock.put.mockRejectedValueOnce(new Error("conflict"));
    await publish();
    vi.advanceTimersByTime(1);
    await failed();
    await publish();
    expect((await GET(request())).status).toBe(200);
});
it("coalesces a burst per instance, independent cold starts read storage only", async () => {
    mock.get.mockClear();
    const instances = [GET];
    for (let i = 0; i < 3; i++) {
        vi.resetModules();
        instances.push((await import("./summary")).GET);
    }
    const replies = await Promise.all(Array.from({length: 100}, (_, i) => instances[i % 4](request())));
    expect(replies.every(r => r.ok)).toBe(true);
    expect(mock.get).toHaveBeenCalledTimes(4);
    expect(query).toHaveBeenCalledTimes(5);
});

// Opt-in synthetic replay. Even when every GET revalidates at origin, no SQL on reads.
it.runIf(process.env.REPLAY_SUMMARY === "1")("56871 GETs over 2016 occupied five-minute bins", async () => {
    const start = Date.now();
    const req = request();
    for (let i = 0; i < 56871; i++) {
        const elapsed = Math.floor(i * 604800000 / 56871);
        vi.setSystemTime(start + elapsed);
        if (i && Math.floor(elapsed / (SUMMARY_MINUTES * 60000)) !== Math.floor((i - 1) * (10080 / SUMMARY_MINUTES) / 56871)) await publish();
        if (!(await GET(req)).ok) throw new Error("bad replay response");
    }
    expect(query).toHaveBeenCalledTimes(5 * 10080 / SUMMARY_MINUTES);
    expect(mock.get).toHaveBeenCalledTimes(56871 + 10080 / SUMMARY_MINUTES);
}, 180000);

it.each([10, 15, 20, 30] as const)("uses a three minute grace after %i minutes of indexed age", minutes => {
    const now = Date.now();
    const clock = timing(minutes, now, String((now - 30000) / 1000))!;
    expect(clock.staleAt).toBe(now + minutes * 60000 - 30000);
    expect(clock.expiresAt - clock.staleAt).toBe(180000);
    expect(timing(minutes, now, null)).toBeNull();
});

it("does not renew old chain data by republishing, and recovers on a new cursor", async () => {
    const old = await decodeSnapshot(new Response(mock.body));
    vi.advanceTimersByTime(SUMMARY_MINUTES * 60000);
    mock.body = await encodeSnapshot({...old, generatedAt: Date.now()});
    const r = await GET(request());
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect((await r.json()).staleAt).toBe(Date.now());
    vi.advanceTimersByTime(180000);
    expect((await GET(request())).status).toBe(503);
    mock.block = "124";
    await publish();
    expect((await GET(request())).status).toBe(200);
});

it("handles a delayed public overwrite without serving behind the requested block", async () => {
    const old = mock.body;
    vi.advanceTimersByTime(SUMMARY_MINUTES * 60000 + 60_000);
    mock.block = "124";
    await publish();
    expect(mock.put.mock.calls[1][2].cacheControlMaxAge).toBe(60);
    const updated = mock.body;
    mock.body = old;
    expect((await GET(request("?v=124"))).status).toBe(503);
    const delayed = await GET(request());
    expect((await delayed.json()).staleAt).toBeLessThan(Date.now());
    expect(delayed.headers.get("cache-control")).toContain("no-store");
    vi.advanceTimersByTime(60_000);
    mock.body = updated;
    expect((await GET(request("?v=124"))).status).toBe(200);
});

it("keeps session, order, points and membership fields out of both user responses", async () => {
    const data = await decodeSnapshot(new Response(mock.body));
    data.list[0].order = "exclude";
    data.windows[86400].a.points = "exclude";
    data.joined = true;
    mock.body = await encodeSnapshot(data);
    for (const cookie of ["session=a", "session=b"]) {
        const response = await GET(new Request(request(), {headers: {cookie}}));
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.has("set-cookie")).toBe(false);
        expect(await response.text()).not.toMatch(/order|points|exclude|joined|session/);
    }
});

it("ignores snapshot mode outside production and never publishes from preview", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    mock.get.mockClear();
    mock.put.mockClear();
    await publish();
    const {snapshotAnswer} = await import("../_lib/summarySnapshot");
    expect(await snapshotAnswer(86400, null)).toBeUndefined();
    expect(mock.get).not.toHaveBeenCalled();
    expect(mock.put).not.toHaveBeenCalled();
});

it("rejects bytes changed by a different writer and fails closed without the key", async () => {
    const original = mock.body!;
    const data = new Uint8Array(await original.arrayBuffer());
    data[0] ^= 1;
    mock.body = new Blob([data]);
    expect((await GET(request())).status).toBe(503);
    mock.body = original;
    vi.stubEnv("MAPAE_SUMMARY_SIGNING_KEY", "");
    expect((await GET(request())).status).toBe(503);
});

it("never serves a snapshot at 33 minutes", async () => {
    expect(MAX_AGE_MS).toBe(33 * 60_000);
    vi.advanceTimersByTime(MAX_AGE_MS);
    expect((await GET(request())).status).toBe(503);
});

it("reports build size without exposing any key, and disables publication on rollback", async () => {
    vi.stubEnv("MAPAE_SUMMARY_SNAPSHOT", "build");
    mock.block = "124";
    expect(await publish()).toEqual({published: true, bytes: mock.body!.size, indexedBlock: "124", generatedAt: Date.now()});
    const {snapshotAnswer} = await import("../_lib/summarySnapshot");
    expect(await snapshotAnswer(86400, null)).toBeUndefined();
    vi.stubEnv("MAPAE_SUMMARY_SNAPSHOT", "");
    mock.get.mockClear();
    mock.put.mockClear();
    expect(await publish()).toBeUndefined();
    expect(await snapshotAnswer(86400, null)).toBeUndefined();
    expect(mock.get).not.toHaveBeenCalled();
    expect(mock.put).not.toHaveBeenCalled();
});

it("refuses oversized data before signing or serving", async () => {
    await expect(encodeSnapshot("a".repeat(4 * 1024 * 1024))).rejects.toThrow("too large");
    mock.body = new Blob([new Uint8Array(192 * 1024 + 1)]);
    expect((await GET(request())).status).toBe(503);
});

it("recovers both expired windows via a conditional refresh bound to signed bytes", async () => {
    vi.advanceTimersByTime(6 * 60 * 60 * 1000);
    for (const w of [3600, 86400]) expect((await GET(request("?window=" + w))).status).toBe(503);
    mock.block = "125";
    mock.get.mockImplementationOnce(async () => ({statusCode: 200, stream: mock.body, blob: {etag:'"revision"'}}));
    expect(await publish()).toMatchObject({published:true});
    expect(mock.put.mock.calls.at(-1)![2].ifMatch).toBe("revision");
    for (const w of [3600, 86400]) {
        const res = await GET(request("?window=" + w));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({window:w, indexedBlock:"125", generatedAt:Date.now()});
    }
});

it("refuses inconsistent revisions and records only a bounded failure category", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const etag of ["", 'W/"revision"', "changed"]) {
        mock.head.mockImplementationOnce(async (pathname: string) => ({pathname,etag}));
        expect(await publish()).toEqual({published:false});
    }
    expect(mock.put).toHaveBeenCalledTimes(1);
    mock.block = "124";
    mock.put.mockRejectedValueOnce(new Error("fixture-private-details"));
    expect(await publish()).toEqual({published:false});
    expect(log).toHaveBeenLastCalledWith("summary publication failed", {stage:"put",reason:"other"});
    expect(JSON.stringify(log.mock.calls)).not.toContain("fixture-private");
});

it("keeps both windows signed over three consecutive cycles, with one winner per revision", async () => {
    const log = vi.spyOn(console,"error").mockImplementation(()=>{});
    let serial = 0;
    mock.get.mockImplementation(async () => ({statusCode:200, stream:mock.body, blob:{etag:'"rev'+serial+'"'}}));
    mock.head.mockImplementation(async (pathname:string)=>({pathname,etag:"rev"+serial,size:mock.body!.size}));
    mock.put.mockImplementation(async (_:string,body:Blob,options:{ifMatch:string})=>{
        if (options.ifMatch !== "rev"+serial) throw new Error("CAS failed");
        serial++;
        mock.body=body;
    });
    vi.advanceTimersByTime(7*3600_000);
    for (let i=1;i<=3;i++) {
        mock.block=String(123+i);
        const results=await Promise.all([publish(),publish()]);
        expect(serial).toBe(i);
        expect(results.some(r=>r?.published)).toBe(true);
        expect(results.filter(r=>r?.published && !("reused" in r))).toHaveLength(1);
        const puts=mock.put.mock.calls.length;
        expect(await publish()).toMatchObject({published:true,reused:true});
        expect(mock.put.mock.calls.length).toBe(puts);
        for (const w of [3600,86400]) {
            const a=await GET(request("?window="+w+"&v="+mock.block));
            expect(a.status).toBe(200);
            expect(await a.json()).toMatchObject({window:w,indexedBlock:mock.block,generatedAt:Date.now()});
        }
        vi.advanceTimersByTime(30*60_000);
    }
    expect((await GET(request("?v=127"))).status).toBe(503);
    const before=mock.put.mock.calls.length;
    const bad=new Uint8Array(await mock.body!.arrayBuffer());
    bad[0]^=1;
    mock.body=new Blob([bad]);
    expect(await publish()).toEqual({published:false});
    expect(log).toHaveBeenLastCalledWith("summary publication failed",{stage:"read-verify",reason:"invalid snapshot"});
    expect(mock.put.mock.calls.length).toBe(before);
    for (const w of [3600,86400]) expect((await GET(request("?window="+w))).status).toBe(503);
});

it("requests identity only for publishers and forwards the exact strong store validator", async () => {
    const tag = '"s3-version"';
    mock.get.mockImplementation(async (_:string, options:{headers?: Record<string,string>})=>({
        statusCode:200, stream:mock.body, blob:{etag:options.headers?.["accept-encoding"] === "identity" ? tag : "W/"+tag}
    }));
    mock.head.mockImplementation(async (pathname:string)=>({pathname,etag:tag,size:mock.body!.size}));
    vi.advanceTimersByTime(7*3600_000);
    for (let cycle=1; cycle<=3; cycle++) {
        mock.block=String(123+cycle);
        expect(await publish()).toMatchObject({published:true});
        expect(mock.put.mock.calls.at(-1)![2].ifMatch).toBe(tag);
        for (const w of [3600,86400]) {
            const r=await GET(request("?window="+w));
            expect(r.status).toBe(200);
            expect(mock.get.mock.calls.at(-1)![1].headers).toBeUndefined();
        }
        vi.advanceTimersByTime(30*60_000);
    }
    const n=mock.put.mock.calls.length;
    vi.spyOn(console,"error").mockImplementation(()=>{});
    mock.get.mockImplementationOnce(async()=>({statusCode:200,stream:mock.body,blob:{etag:"W/"+tag}}));
    expect(await publish()).toEqual({published:false});
    expect(mock.put.mock.calls.length).toBe(n);
});
