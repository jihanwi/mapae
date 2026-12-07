import {describe, expect, it} from "vitest";
import {showTryGuideEntry, tryGuideSteps, TryGuideInput, walletDetected} from "./tryGuide";

const base: TryGuideInput = {walletDetected: false, connected: false, rightChain: false, eth: undefined, verified: false, krw: undefined};
const done = (i: Partial<TryGuideInput>) => {
    const s = tryGuideSteps({...base, ...i});
    return [s.wallet, s.network, s.gas, s.onboard];
};

describe("tryGuideSteps", () => {
    it("nothing is done without a wallet", () => {
        expect(done({})).toEqual([false, false, false, false]);
    });
    it("a detected wallet finishes step 1 only", () => {
        expect(done({walletDetected: true})).toEqual([true, false, false, false]);
    });
    it("a connected wallet counts as a wallet even when none is injected", () => {
        expect(done({connected: true, rightChain: true})).toEqual([true, true, false, false]);
    });
    it("connected on the wrong chain leaves step 2 open, and the later steps with it", () => {
        expect(done({walletDetected: true, connected: true, rightChain: false, eth: 5n, verified: true, krw: 5n})).toEqual([true, false, false, false]);
    });
    it("step 3 needs ETH above zero", () => {
        const on = {walletDetected: true, connected: true, rightChain: true};
        expect(done({...on, eth: undefined})).toEqual([true, true, false, false]);
        expect(done({...on, eth: 0n})).toEqual([true, true, false, false]);
        expect(done({...on, eth: 1n})).toEqual([true, true, true, false]);
    });
    it("step 4 needs both verification and KRWs", () => {
        const on = {walletDetected: true, connected: true, rightChain: true, eth: 1n};
        expect(done({...on, verified: true})).toEqual([true, true, true, false]);
        expect(done({...on, krw: 1n})).toEqual([true, true, true, false]);
        expect(done({...on, verified: true, krw: 0n})).toEqual([true, true, true, false]);
        expect(done({...on, verified: true, krw: 1n})).toEqual([true, true, true, true]);
    });
    it("reports the two halves of step 4 separately", () => {
        const s = tryGuideSteps({...base, connected: true, rightChain: true, verified: true, krw: 0n});
        expect(s.verified).toBe(true);
        expect(s.krw).toBe(false);
    });
    it("step 4 can finish before step 3 (KRWs without gas left)", () => {
        expect(done({connected: true, rightChain: true, eth: 0n, verified: true, krw: 1n})).toEqual([true, true, false, true]);
    });
});

describe("walletDetected", () => {
    it("is false with only the generic connector and no window.ethereum", () => {
        expect(walletDetected(["injected"], false)).toBe(false);
        expect(walletDetected([], true)).toBe(false);
    });
    it("is true when window.ethereum backs the generic connector", () => {
        expect(walletDetected(["injected"], true)).toBe(true);
    });
    it("is true when a wallet announced itself", () => {
        expect(walletDetected(["injected", "io.metamask"], false)).toBe(true);
    });
});

describe("showTryGuideEntry", () => {
    it("shows when not connected", () => {
        expect(showTryGuideEntry({connected: false, ready: false, verified: false, krw: undefined})).toBe(true);
    });
    it("stays hidden while a connected wallet's state is loading", () => {
        expect(showTryGuideEntry({connected: true, ready: false, verified: false, krw: 0n})).toBe(false);
    });
    it("shows while onboarding is open", () => {
        expect(showTryGuideEntry({connected: true, ready: true, verified: false, krw: 1n})).toBe(true);
        expect(showTryGuideEntry({connected: true, ready: true, verified: true, krw: 0n})).toBe(true);
        expect(showTryGuideEntry({connected: true, ready: true, verified: true, krw: undefined})).toBe(true);
    });
    it("hides once verified with KRWs", () => {
        expect(showTryGuideEntry({connected: true, ready: true, verified: true, krw: 1n})).toBe(false);
    });
});
