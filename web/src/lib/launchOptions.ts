// W-T61 (v3.6): the launch options of the create form. The factory checks
//   startTime == 0 (now) or now + MIN_START_DELAY <= startTime <= now + MAX_START_DELAY,
// and a scheduled launch takes no Dev first buy. The bounds come from the factory (read on the page).
// The form asks for SUBMIT_MARGIN_SEC more than the minimum, so a transaction that lands a little
// late still passes the factory's check.

import {utcOffsetLabel} from "./format";

export type StartMode = "now" | "scheduled";

/** Quick picks for a scheduled start (seconds from now): 30 min, 1 h, 24 h. */
export const QUICK_DELAYS = [{key: "in30m", sec: 1800}, {key: "in1h", sec: 3600}, {key: "in24h", sec: 86_400}] as const;
export type QuickKey = (typeof QUICK_DELAYS)[number]["key"];

/** Extra time over MIN_START_DELAY required when submitting. */
export const SUBMIT_MARGIN_SEC = 120;

export type StartCheck = {ok: true} | {ok: false; reason: "pick" | "tooSoon" | "tooLate"};

/** A scheduled start chosen in the form, checked against the factory bounds at `nowSec`. */
export function checkStart(startSec: number | null, nowSec: number, minDelay: number, maxDelay: number): StartCheck {
    if (startSec === null || !Number.isFinite(startSec)) return {ok: false, reason: "pick"};
    if (startSec < nowSec + minDelay + SUBMIT_MARGIN_SEC) return {ok: false, reason: "tooSoon"};
    if (startSec > nowSec + maxDelay) return {ok: false, reason: "tooLate"};
    return {ok: true};
}

/** W-T77: the earliest value the datetime-local input offers: what checkStart accepts
 *  (now + minDelay + SUBMIT_MARGIN_SEC), rounded up to a whole minute (the input has no seconds). */
export const minStartInputSec = (nowSec: number, minDelay: number) => Math.ceil((nowSec + minDelay + SUBMIT_MARGIN_SEC) / 60) * 60;

/** Whole minutes the earliest allowed pick lies ahead (shown in the "too soon" reason). */
export const earliestMinutes = (minDelay: number) => Math.ceil((minDelay + SUBMIT_MARGIN_SEC) / 60);

/** The createCurve arguments the options turn into: startTime (0 = now) and the Dev first buy,
 *  which is always 0 for a scheduled launch (the factory would revert it). */
export function launchArgs(mode: StartMode, startSec: number | null, devBuy: bigint, verifiedOnly: boolean) {
    const scheduled = mode === "scheduled" && startSec !== null;
    return {
        options: {startTime: scheduled ? BigInt(Math.floor(startSec)) : 0n, verifiedOnly},
        devBuy: mode === "scheduled" ? 0n : devBuy,
    };
}

/** `<input type="datetime-local">` value (local time, minutes) -> unix seconds; null when empty or invalid. */
export function parseLocalDateTime(v: string): number | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
    const ms = new Date(v).getTime();
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/** Unix seconds -> `<input type="datetime-local">` value in local time (minutes). */
export function toLocalInput(sec: number): string {
    const d = new Date(sec * 1000);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// W-T77: utcOffsetLabel lives in lib/format (fmtWhen uses it); re-exported for the create form.
export {utcOffsetLabel};

/** "11월 21일 오후 9:00" / "Nov 21, 9:00 PM" in the viewer's time zone; `withZone` (W-T77) adds
 *  the offset, "11월 21일 오후 9:00 (UTC+9)". */
export function startLabel(sec: number | bigint, locale: string, withZone = false): string {
    const s = new Date(Number(sec) * 1000).toLocaleString(locale, {month: locale.startsWith("ko") ? "long" : "short", day: "numeric", hour: "numeric", minute: "2-digit"});
    return withZone ? `${s} (${utcOffsetLabel(Number(sec))})` : s;
}
