// GET /api/cron/index (Vercel Cron, every 30 minutes): index CurveCreated, Buy/Sell/Graduated,
// Swapped and token Transfers into Neon, then (W-T33, W-T40) the offerings of every L1 factory on their own cursor.
// CRON_SECRET is checked before anything else. An L1 failure is logged and leaves L0 committed.
import {publishSummary} from "../_lib/summarySnapshot.js";
import * as db from "../_lib/db.js";
import {CRON_INDEX_OPTS, cronAuthorized, runCron} from "../_lib/indexer.js";
import {cronDeps, l1Deps} from "../_lib/cronDeps.js";
import {indexL1Once, withL1} from "../_lib/indexerL1.js";
import {json} from "../_lib/http.js";

export const maxDuration = 60;
const noStore = {"Cache-Control": "private, no-store"};

export async function GET(request: Request): Promise<Response> {
    const authorization = request.headers.get("authorization");
    const secret = process.env.CRON_SECRET;
    if (!cronAuthorized(authorization, secret)) return json(401, {ok: false, error: "unauthorized"}, noStore);
    let sql: db.Sql;
    try {
        sql = db.getSql();
    } catch (e) {
        console.error("cron: database unavailable", e);
        return json(503, {ok: false, error: "unavailable"}, noStore);
    }
    try {
        const r = await withL1(
            () => runCron(authorization, secret, cronDeps(sql), CRON_INDEX_OPTS),
            () => indexL1Once(l1Deps(sql), CRON_INDEX_OPTS)
        );
        const snapshot = r.status === 200 ? await publishSummary(sql) : undefined;
        return json(r.status, snapshot ? {...r.body, snapshot} : r.body, noStore);
    } catch (e) {
        // ensureSchema / readNextBlock / loadCurves / head failures (before any range)
        console.error("cron: failed before indexing", e);
        return json(500, {ok: false, error: "failed"}, noStore);
    }
}
