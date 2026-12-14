// W-T84: a wall clock for relative-time labels ("3 min ago").
// A plain setInterval is not enough: timers stop while the machine sleeps and are throttled in a
// hidden tab, so on return the stored "now" can be hours old and a day-old trade reads "just now"
// until the next tick. The clock therefore also re-reads the time whenever the page is shown again.

export type ClockEnv = {
    nowMs: () => number;
    setInterval: (fn: () => void, ms: number) => unknown;
    clearInterval: (id: unknown) => void;
    /** document-like: "visibilitychange"; window-like: "focus" and "pageshow". Absent outside a browser. */
    doc?: {addEventListener: (t: string, fn: () => void) => void; removeEventListener: (t: string, fn: () => void) => void; visibilityState?: string};
    win?: {addEventListener: (t: string, fn: () => void) => void; removeEventListener: (t: string, fn: () => void) => void};
};

const WINDOW_EVENTS = ["focus", "pageshow"] as const;

/** Calls `set(unix seconds)` every `ms` and whenever the page becomes visible, gains focus or is
 *  restored from the back/forward cache. Returns the stop function. */
export function startClock(set: (nowSec: number) => void, ms: number, env: ClockEnv): () => void {
    const read = () => set(Math.floor(env.nowMs() / 1000));
    const onVisible = () => {
        if (!env.doc || env.doc.visibilityState === undefined || env.doc.visibilityState === "visible") read();
    };
    const id = env.setInterval(read, ms);
    env.doc?.addEventListener("visibilitychange", onVisible);
    for (const e of WINDOW_EVENTS) env.win?.addEventListener(e, read);
    return () => {
        env.clearInterval(id);
        env.doc?.removeEventListener("visibilitychange", onVisible);
        for (const e of WINDOW_EVENTS) env.win?.removeEventListener(e, read);
    };
}

export const browserClockEnv = (): ClockEnv => ({
    nowMs: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>),
    doc: typeof document === "undefined" ? undefined : document,
    win: typeof window === "undefined" ? undefined : window,
});
