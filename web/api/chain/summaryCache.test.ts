import {afterEach, describe, expect, it, vi} from "vitest";
import {GET} from "./summary";

const db = vi.hoisted(() => ({query: vi.fn(), block: "100", reads: 0, fail: false}));
vi.mock("../_lib/db.js", async (original) => ({...await original<typeof import("../_lib/db.js")>(), getSql: () => db}));

db.query.mockImplementation(async (sql: string) => {
    if (sql.includes("next_block")) return [{b: db.block, ts: "10"}];
    if (sql.includes("GROUP BY t.curve")) {
        db.reads++;
        if (db.fail) throw new Error("synthetic failure");
        return [{curve: "a", trades24h: db.reads}];
    }
    if (sql.includes("FROM mapae_curves m")) return [];
    throw new Error("Unexpected query");
});
const get = (query = "", headers: Record<string, string> = {}) =>
    GET(new Request("https://example.test/api/chain/summary" + query, {headers}));

afterEach(() => {
    vi.useRealTimers();
    db.fail = false;
    db.query.mockClear();
    db.reads = 0;
});

describe("summary origin reads", () => {
    it("shares only the aggregate across ten concurrent origin requests", async () => {
        db.block = "100";
        const replies = await Promise.all(Array.from({length: 10}, (_, i) => get("?v=" + i, {cookie: "session=" + i})));
        console.info("SQL calls", db.query.mock.calls.length, "aggregate", db.reads);
        expect(db.query).toHaveBeenCalledTimes(21);
        for (const r of replies) {
            expect(r.headers.get("cache-control")).toContain("no-store");
            expect(r.headers.has("set-cookie")).toBe(false);
            expect((await r.json()).curves.a.trades24h).toBe(1);
        }
    });
    it("expires at five seconds and separates windows and cursor changes", async () => {
        vi.useFakeTimers();
        db.block = "101";
        await get();
        vi.advanceTimersByTime(4999);
        await get("?window=86400");
        expect(db.reads).toBe(1);
        await get("?window=3600");
        expect(db.reads).toBe(2);
        vi.advanceTimersByTime(1);
        await get();
        db.block = "102";
        await get();
        expect(db.reads).toBe(4);
    });
    it("evicts failed reads and never shares errors or authenticated responses", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        db.block = "103";
        db.fail = true;
        const failed = await get();
        log.mockRestore();
        expect(failed.status).toBe(503);
        db.fail = false;
        const recovered = await get("", {authorization: "Bearer synthetic"});
        expect(recovered.status).toBe(200);
        expect(db.reads).toBe(2);
        for (const r of [failed, recovered, await get("?window=0"), await get("?bad=1"), await get("", {origin: "https://other.test"})])
            expect(r.headers.get("cache-control")).toContain("no-store");
    });
});
