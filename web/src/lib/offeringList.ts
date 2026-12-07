// W-T63: the offering list's two sections and the commit panel's quick amounts. Pure helpers.
import {isRefundState} from "./offeringPhase";

export type ListOffering = {settled: boolean; refunding: boolean; phase?: number; deadline: bigint};

/** Open for commits now: not settled, not in refunds, deadline still ahead (the frozen last two
 *  hours included). The same test the list card and the detail page use for "live". */
export const isOpenNow = (o: ListOffering, nowMs: number) => !o.settled && !isRefundState(o) && Number(o.deadline) * 1000 > nowMs;

const cmp = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** Order of the closed section's groups (W-T77): settled, then past the deadline awaiting settle,
 *  then in refunds. */
const closedRank = (o: ListOffering) => (o.settled ? 0 : isRefundState(o) ? 2 : 1);

/** "OPEN NOW" (nearest deadline first) and "SETTLED AND CLOSED" (everything else, by group: settled,
 *  past the deadline awaiting settle, in refunds; latest deadline first inside a group). */
export function offeringSections<T extends ListOffering>(offerings: readonly T[], nowMs: number): {open: T[]; closed: T[]} {
    const open = offerings.filter((o) => isOpenNow(o, nowMs)).sort((a, b) => cmp(a.deadline, b.deadline));
    const closed = offerings.filter((o) => !isOpenNow(o, nowMs)).sort((a, b) => closedRank(a) - closedRank(b) || cmp(b.deadline, a.deadline));
    return {open, closed};
}

const WHOLE_KRW = 10n ** 18n;

/** The progress figure of a list card or the home strip (W-T77): "0%" with no commitment, one
 *  decimal below 1% ("0.1%", and "<0.1%" for a commitment too small to show), a whole number from
 *  1% on (floored, as before). */
export function pctText(committed: bigint, target: bigint): string {
    if (target <= 0n || committed <= 0n) return "0%";
    const tenths = (committed * 1000n) / target; // 0.1% units, floored
    if (tenths === 0n) return "<0.1%";
    if (tenths < 10n) return `0.${tenths}%`;
    return `${tenths / 10n}%`;
}

/** The commit panel's "Min" and "Up to limit" amounts from values already read. `null` hides or
 *  disables the button. Up to limit = walletLimit - committed (none when nothing is left or there
 *  is no limit), capped by the KRWs balance when it is known (W-T82: a 100,000 balance must not
 *  fill 1,500,000 and trip the balance warning). A balance used as the cap is floored to whole
 *  KRWs, so 99,490.17 fills 99,490 and not eighteen decimals; under 1 KRWs turns it off. What is
 *  left under the wallet limit is never rounded. `balance` undefined
 *  (not connected, still loading) leaves the limit uncapped. Min = minCommit, only when it still
 *  fits under the limit; the balance does not touch it, the guard's insufficient-balance line
 *  explains that case. */
export function quickCommits(minCommit: bigint, walletLimit: bigint, myCommitted: bigint, balance?: bigint): {min: bigint | null; upTo: bigint | null} {
    const left = walletLimit > 0n ? (walletLimit > myCommitted ? walletLimit - myCommitted : 0n) : null;
    const min = minCommit > 0n && (left === null || minCommit <= left) ? minCommit : null;
    const capped = left !== null && balance !== undefined && balance < left ? balance - (balance % WHOLE_KRW) : left;
    const upTo = capped !== null && capped > 0n ? capped : null;
    return {min, upTo};
}
