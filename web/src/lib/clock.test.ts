import {describe, expect, it} from "vitest";
import {ClockEnv, startClock} from "./clock";
import {agoOf} from "./format";

type Target = {listeners: Map<string, Set<() => void>>; addEventListener: (t: string, fn: () => void) => void; removeEventListener: (t: string, fn: () => void) => void; fire: (t: string) => void};
const target = (): Target => {
    const listeners = new Map<string, Set<() => void>>();
    return {
        listeners,
        addEventListener: (t, fn) => void (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(fn),
        removeEventListener: (t, fn) => void listeners.get(t)?.delete(fn),
        fire: (t) => listeners.get(t)?.forEach((fn) => fn()),
    };
};

function setup() {
    const t = {ms: 1_000_000_000_000};
    const ticks: Array<() => void> = [];
    const cleared: unknown[] = [];
    const doc = Object.assign(target(), {visibilityState: "visible"});
    const win = target();
    const env: ClockEnv = {nowMs: () => t.ms, setInterval: (fn) => ticks.push(fn), clearInterval: (id) => void cleared.push(id), doc, win};
    const seen: number[] = [];
    const stop = startClock((n) => void seen.push(n), 15_000, env);
    return {t, ticks, cleared, doc, win, seen, stop};
}

describe("startClock (W-T84)", () => {
    it("ticks on the interval", () => {
        const s = setup();
        s.t.ms += 15_000;
        s.ticks[0]();
        expect(s.seen).toEqual([1_000_000_015]);
    });
    it("a day asleep: the stale clock says 'now' for yesterday's trade, the wake-up events correct it", () => {
        const s = setup();
        const tradeTs = 1_000_000_000 - 20; // 20 s before the machine went to sleep
        const stale = 1_000_000_000; // the stored "now": no tick ran during sleep
        expect(agoOf(stale, tradeTs)).toEqual({unit: "now", n: 0}); // the reported symptom
        s.t.ms += 86_400_000; // next morning, before the next interval tick
        s.doc.fire("visibilitychange");
        expect(s.seen).toEqual([1_000_086_400]);
        expect(agoOf(s.seen[0], tradeTs)).toEqual({unit: "day", n: 1});
        s.win.fire("focus");
        s.win.fire("pageshow");
        expect(s.seen).toHaveLength(3);
    });
    it("does not read the time when the page is being hidden", () => {
        const s = setup();
        s.doc.visibilityState = "hidden";
        s.doc.fire("visibilitychange");
        expect(s.seen).toEqual([]);
    });
    it("stop clears the interval and every listener", () => {
        const s = setup();
        s.stop();
        expect(s.cleared).toHaveLength(1);
        s.doc.fire("visibilitychange");
        s.win.fire("focus");
        s.win.fire("pageshow");
        expect(s.seen).toEqual([]);
    });
    it("works without a document or window", () => {
        const ticks: Array<() => void> = [];
        const seen: number[] = [];
        const stop = startClock((n) => void seen.push(n), 1000, {nowMs: () => 5_000, setInterval: (fn) => ticks.push(fn), clearInterval: () => {}});
        ticks[0]();
        stop();
        expect(seen).toEqual([5]);
    });
});
