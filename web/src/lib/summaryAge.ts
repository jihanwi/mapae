import type {ServerSummary} from "./chainMerge";

export function summaryAge(data: ServerSummary | undefined, now: number) {
    if (!data?.expiresAt || !data.staleAt || !data.asOf) return "live";
    return now >= data.expiresAt ? "expired" : now >= data.staleAt ? "stale" : "snapshot";
}

export function nextSummaryRead(data: ServerSummary | undefined, now: number) {
    if (!data?.staleAt) return false;
    // Allow one minute for publication. Only the visible tab probes during a delay.
    return Math.max(60_000, data.staleAt + 60_000 - now);
}
