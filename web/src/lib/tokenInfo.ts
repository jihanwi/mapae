// W-T84: token page info tab helpers (pure).

/** Created time (unix seconds) of `curve` from the summary list; undefined without a list or a row. */
export function infoCreatedTs(list: readonly {curve: string; createdTs: string}[] | undefined, curve: string): number | undefined {
    const row = list?.find((r) => r.curve.toLowerCase() === curve.toLowerCase());
    const n = row ? Number(row.createdTs) : NaN;
    return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** createdTs is interpolated by the indexer, so an immediate start can differ from it slightly. */
export const SCHEDULED_SLACK_SEC = 120;

/** The start-time row shows for a scheduled token: one that has not started yet, or whose start is
 *  clearly later than its creation. Unknown creation time and already started: not shown. */
export function infoShowsStart(p: {started: boolean; startSec: number; createdTs: number | undefined}): boolean {
    if (!(p.startSec > 0)) return false;
    if (!p.started) return true;
    return p.createdTs !== undefined && p.startSec > p.createdTs + SCHEDULED_SLACK_SEC;
}
