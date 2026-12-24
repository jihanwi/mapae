// Shared wrapper for the /api/chain/* GET endpoints: CORS, the cache header, a one-time schema
// migration when a table or column is missing (withSchemaRetry), and 503 on failure.
import {cors, forbiddenOrigin, json, preflight} from "./http.js";
import {ensureSchema, getSql, Sql, withSchemaRetry} from "./db.js";

export const CHAIN_CACHE = "s-maxage=120, stale-while-revalidate=600";
/** /api/chain/offerings carries the indexer position (the client's data version): kept short. */
export const SUMMARY_CACHE = "s-maxage=15, stale-while-revalidate=60";

/** `v` is the client's data version (indexedBlock), a cache key only: digits, at most 20. */
const VERSION_RE = /^\d{1,20}$/;

/** True when every query parameter is one of `allowed` or a well-formed `v`. */
export function paramsAllowed(params: URLSearchParams, allowed: readonly string[]): boolean {
    for (const [k, val] of params) {
        if (k === "v") {
            if (!VERSION_RE.test(val)) return false;
        } else if (!allowed.includes(k)) {
            return false;
        }
    }
    return true;
}

export type ChainGetOpts = {
    /** Query parameters this endpoint reads (besides `v`); anything else is a 400. */
    params: readonly string[];
    cache?: string;
    /** Only undefined opts into SQL. Errors must never trigger a database fallback. */
    beforeSql?: (params: URLSearchParams) => Promise<Answer | undefined>;
};

export type Answer = {status: number; body: unknown; noStore?: boolean};

export function chainGet(name: string, opts: ChainGetOpts, run: (sql: Sql, params: URLSearchParams) => Promise<Answer>) {
    return {
        GET: async (request: Request): Promise<Response> => {
            const c = cors(request);
            const privateHeaders = {...c.headers, "Cache-Control": "private, no-store"};
            if (!c.allowed) return forbiddenOrigin({...c, headers: privateHeaders});
            const params = new URL(request.url).searchParams;
            if (!paramsAllowed(params, opts.params)) return json(400, {error: "bad_request"}, privateHeaders);
            try {
                let r = await opts.beforeSql?.(params);
                if (!r) {
                    const sql = getSql();
                    r = await withSchemaRetry(`chain/${name}`, () => run(sql, params), () => ensureSchema(sql));
                }
                const anonymous = !request.headers.has("cookie") && !request.headers.has("authorization");
                const headers = r.status === 200 && anonymous && !r.noStore
                    ? {...c.headers, "Cache-Control": opts.cache ?? CHAIN_CACHE}
                    : privateHeaders;
                return json(r.status, r.body, headers);
            } catch (e) {
                console.error(`chain/${name} failed`, e);
                return json(503, {error: "unavailable"}, privateHeaders);
            }
        },
        OPTIONS: (request: Request): Response => preflight(request),
    };
}

export const badRequest: Answer = {status: 400, body: {error: "bad_request"}};
