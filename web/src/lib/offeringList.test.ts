import {describe, expect, it} from "vitest";
import {offeringSections, pctText, quickCommits} from "./offeringList";

const NOW = 1_800_000_000_000;
const sec = (s: number) => BigInt(Math.floor(NOW / 1000) + s);
type O = {id: string; settled: boolean; refunding: boolean; phase?: number; deadline: bigint};
const o = (id: string, p: Partial<O>): O => ({id, settled: false, refunding: false, phase: 1, deadline: sec(3600), ...p});
const ids = (xs: O[]) => xs.map((x) => x.id);

describe("offeringSections", () => {
    it("no open offering", () => {
        const s = offeringSections([o("s", {settled: true, phase: 3}), o("r", {refunding: true, phase: 4})], NOW);
        expect(s.open).toEqual([]);
        expect(ids(s.closed).sort()).toEqual(["r", "s"]);
    });
    it("open only, nearest deadline first (the frozen last hours count as open)", () => {
        const s = offeringSections([o("far", {deadline: sec(86_400)}), o("frozen", {deadline: sec(600)}), o("mid", {deadline: sec(7200)})], NOW);
        expect(ids(s.open)).toEqual(["frozen", "mid", "far"]);
        expect(s.closed).toEqual([]);
    });
    it("closed only: settled, then awaiting settle, then in refunds (W-T77)", () => {
        const s = offeringSections([o("old", {settled: true, deadline: sec(-90_000)}), o("ended", {deadline: sec(-60)}), o("ref", {refunding: true, deadline: sec(-5000)})], NOW);
        expect(s.open).toEqual([]);
        expect(ids(s.closed)).toEqual(["old", "ended", "ref"]);
    });
    it("mixed: refund state by phase 4 alone is closed too, after the settled one", () => {
        const s = offeringSections([o("live", {}), o("p4", {phase: 4}), o("set", {settled: true, deadline: sec(-10)})], NOW);
        expect(ids(s.open)).toEqual(["live"]);
        expect(ids(s.closed)).toEqual(["set", "p4"]);
    });
    it("W-T77: two in refunds, two settled, one awaiting settle: by group, latest deadline first inside a group", () => {
        const s = offeringSections([
            o("refNew", {refunding: true, phase: 4, deadline: sec(-1000)}),
            o("setOld", {settled: true, phase: 3, deadline: sec(-500_000)}),
            o("refOld", {refunding: true, phase: 4, deadline: sec(-300_000)}),
            o("wait", {deadline: sec(-2000)}),
            o("setNew", {settled: true, phase: 3, deadline: sec(-400_000)}),
        ], NOW);
        expect(s.open).toEqual([]);
        expect(ids(s.closed)).toEqual(["setNew", "setOld", "wait", "refNew", "refOld"]);
    });
});

describe("pctText (W-T77)", () => {
    const E = 10n ** 18n;
    it("no commitment is 0%; below 1% one decimal; from 1% a whole number", () => {
        expect(pctText(0n, 5_000_000n * E)).toBe("0%");
        expect(pctText(5_000n * E, 5_000_000n * E)).toBe("0.1%");
        expect(pctText(49_999n * E, 5_000_000n * E)).toBe("0.9%");
        expect(pctText(50_000n * E, 5_000_000n * E)).toBe("1%");
        expect(pctText(2_499_999n * E, 5_000_000n * E)).toBe("49%");
        expect(pctText(5_000_000n * E, 5_000_000n * E)).toBe("100%");
        expect(pctText(6_000_000n * E, 5_000_000n * E)).toBe("120%");
    });
    it("a commitment too small for one decimal never reads as zero", () => {
        expect(pctText(1_000n * E, 5_000_000n * E)).toBe("<0.1%");
    });
    it("no target: 0%", () => {
        expect(pctText(1n, 0n)).toBe("0%");
    });
});

describe("quickCommits", () => {
    const E = 10n ** 18n;
    it("min and the rest of the wallet limit", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 1_000_000n * E)).toEqual({min: 10_000n * E, upTo: 4_000_000n * E});
    });
    it("nothing left under the limit: both off", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 5_000_000n * E)).toEqual({min: null, upTo: null});
    });
    it("less than the minimum left: min off, the rest still offered", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 4_995_000n * E)).toEqual({min: null, upTo: 5_000n * E});
    });
    it("no wallet limit: min only", () => {
        expect(quickCommits(10_000n * E, 0n, 0n)).toEqual({min: 10_000n * E, upTo: null});
    });
    it("W-T82: balance below what is left caps 'up to limit' at the balance", () => {
        expect(quickCommits(1_000n * E, 1_500_000n * E, 0n, 100_000n * E)).toEqual({min: 1_000n * E, upTo: 100_000n * E});
    });
    it("W-T82: balance above what is left keeps what is left", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 1_000_000n * E, 9_000_000n * E)).toEqual({min: 10_000n * E, upTo: 4_000_000n * E});
    });
    it("W-T82: zero balance turns 'up to limit' off, min stays", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 0n, 0n)).toEqual({min: 10_000n * E, upTo: null});
    });
    it("W-T82: balance unknown keeps what is left", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 1_000_000n * E, undefined)).toEqual({min: 10_000n * E, upTo: 4_000_000n * E});
    });
    it("W-T82: min is still offered when the balance is below it", () => {
        expect(quickCommits(10_000n * E, 5_000_000n * E, 0n, 500n * E)).toEqual({min: 10_000n * E, upTo: 500n * E});
    });
    it("W-T82: a fractional balance used as the cap is floored to whole KRWs", () => {
        const balance = 99_490n * E + 170_660_202_068_085_779n; // 99,490.17...
        expect(quickCommits(1_000n * E, 1_500_000n * E, 0n, balance)).toEqual({min: 1_000n * E, upTo: 99_490n * E});
    });
    it("W-T82: a balance under 1 KRWs turns 'up to limit' off", () => {
        expect(quickCommits(1_000n * E, 1_500_000n * E, 0n, E / 2n)).toEqual({min: 1_000n * E, upTo: null});
    });
    it("W-T82: what is left under the limit is not rounded when the balance is not the cap", () => {
        expect(quickCommits(1_000n * E, 1_500_000n * E, E / 2n, 9_000_000n * E)).toEqual({min: 1_000n * E, upTo: 1_500_000n * E - E / 2n});
    });
    it("W-T82: no wallet limit stays off whatever the balance", () => {
        expect(quickCommits(10_000n * E, 0n, 0n, 100_000n * E)).toEqual({min: 10_000n * E, upTo: null});
    });
});
