import {expect, it, vi} from "vitest";
import {PokeWatcher} from "./poke";

const stub = vi.hoisted(() => ({cleanup: () => {}, indexedBlock: "1"}));
vi.mock("react", () => ({useEffect: (effect: () => () => void) => { stub.cleanup = effect(); }}));
vi.mock("@tanstack/react-query", () => ({useQueryClient: () => ({})}));
vi.mock("./meta", () => ({API_BASE: ""}));
vi.mock("./activity", () => ({useActivity: () => ({trades: [{block: 20n}], tsOf: () => undefined})}));
vi.mock("./chainData", () => ({useChainSummary: () => ({isSuccess: true, data: stub})}));

it("stops hidden timers, checks immediately on resume and stays idle once caught up", () => {
    const doc = Object.assign(new EventTarget(), {visibilityState: "hidden"});
    const fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("document", doc);
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    try {
        PokeWatcher();
        expect(vi.getTimerCount()).toBe(0);
        expect(fetch).not.toHaveBeenCalled();
        doc.visibilityState = "visible";
        doc.dispatchEvent(new Event("visibilitychange"));
        expect(fetch).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(1);
        doc.visibilityState = "hidden";
        doc.dispatchEvent(new Event("visibilitychange"));
        expect(vi.getTimerCount()).toBe(0);
        stub.cleanup();
        doc.visibilityState = "visible";
        stub.indexedBlock = "20";
        PokeWatcher();
        expect(vi.getTimerCount()).toBe(0);
    } finally {
        stub.cleanup();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    }
});

it("does not wake SQL for trades seen by a passive snapshot viewer", () => {
    const doc = Object.assign(new EventTarget(), {visibilityState: "visible"});
    vi.stubGlobal("document", doc);
    vi.useFakeTimers();
    Object.assign(stub, {indexedBlock: "1", asOf: 123});
    try {
        PokeWatcher();
        expect(vi.getTimerCount()).toBe(0);
    } finally {
        stub.cleanup();
        Reflect.deleteProperty(stub, "asOf");
        vi.useRealTimers();
        vi.unstubAllGlobals();
    }
});
