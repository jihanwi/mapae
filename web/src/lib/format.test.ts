import {describe, expect, it} from "vitest";
import {agoOf, fmt, fmtAxisMcap, fmtAxisPrice, fmtCeil, fmtRound, fmtSig, fmtWhen, sanitizeAmountInput, utcOffsetLabel} from "./format";

const E12 = 10n ** 12n;
const E18 = 10n ** 18n;

describe("price formatting rounds half-up", () => {
    it("shows 0.001875 for a price 1 wei below 1875e12", () => {
        expect(fmtSig(1875n * E12 - 1n, 4)).toBe("0.001875");
    });
    it("rounds at the requested significant digits", () => {
        expect(fmtSig(18745n * 10n ** 11n, 4)).toBe("0.001875"); // 0.0018745 -> half-up
        expect(fmtSig(18744n * 10n ** 11n, 4)).toBe("0.001874");
        expect(fmtSig(562n * 10n ** 6n, 4)).toBe("0.000000000562");
    });
    it("carries into the integer part", () => {
        expect(fmtSig(E18 - 1n, 4)).toBe("1");
        expect(fmtRound(1234n * E18 + E18 / 2n, 0)).toBe("1,235");
    });
});

describe("amount formatting keeps floor", () => {
    it("truncates instead of rounding", () => {
        expect(fmt(1875n * E12 - 1n, 6)).toBe("0.001874");
        expect(fmt(2n * E18 - 1n, 4)).toBe("1.9999");
        expect(fmt(1234n * E18 + (E18 * 9n) / 10n, 0)).toBe("1,234");
    });
});

describe("pay-side formatting rounds up", () => {
    it("6,060,606.07 shows as 6,060,607 at 0 decimals", () => {
        expect(fmtCeil(606060607n * 10n ** 16n, 0)).toBe("6,060,607");
    });
    it("a value exact at the shown precision is unchanged", () => {
        expect(fmtCeil(6_000_000n * E18, 0)).toBe("6,000,000");
        expect(fmtCeil(6_000_000n * E18, 2)).toBe("6,000,000");
        expect(fmtCeil(125n * 10n ** 16n, 2)).toBe("1.25");
        expect(fmtCeil(0n, 2)).toBe("0");
    });
    it("the floor format is unchanged for the same values", () => {
        expect(fmt(606060607n * 10n ** 16n, 0)).toBe("6,060,606");
        expect(fmtCeil(1n, 2)).toBe("0.01");
        expect(fmt(1n, 2)).toBe("0");
    });
});

describe("agoOf", () => {
    it("buckets elapsed seconds", () => {
        expect(agoOf(1000, 990)).toEqual({unit: "now", n: 0});
        expect(agoOf(1000, 1010)).toEqual({unit: "now", n: 0});
        expect(agoOf(1000, 820)).toEqual({unit: "min", n: 3});
        expect(agoOf(10_000, 2_000)).toEqual({unit: "hour", n: 2});
        expect(agoOf(200_000, 0)).toEqual({unit: "day", n: 2});
    });
});

describe("sanitizeAmountInput", () => {
    it("normalizes full-width digits and dots (NFKC)", () => {
        expect(sanitizeAmountInput("１００")).toBe("100");
        expect(sanitizeAmountInput("１．５")).toBe("1.5");
    });
    it("drops commas, signs and other characters, keeps one dot", () => {
        expect(sanitizeAmountInput("1,000")).toBe("1000");
        expect(sanitizeAmountInput("-5")).toBe("5");
        expect(sanitizeAmountInput("1.2.3")).toBe("1.23");
    });
    it("keeps at most 18 fraction digits", () => {
        expect(sanitizeAmountInput("0." + "0".repeat(19))).toBe("0." + "0".repeat(18));
        expect(sanitizeAmountInput("1.1234567890123456789")).toBe("1.123456789012345678");
    });
});

describe("chart axis labels", () => {
    const W = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 12n; // whole units with 6 decimals
    it("KRWs market cap in 만 / 억 (ko)", () => {
        expect(fmtAxisMcap(W(1_988_029), "KRWs", "ko-KR")).toBe("199만");
        expect(fmtAxisMcap(W(30_040_000), "KRWs", "ko-KR")).toBe("3,004만");
        expect(fmtAxisMcap(W(120_000_000), "KRWs", "ko-KR")).toBe("1.2억");
        expect(fmtAxisMcap(W(9_876), "KRWs", "ko-KR")).toBe("9,876");
    });
    it("KRWs market cap in K / M / B (en)", () => {
        expect(fmtAxisMcap(W(1_988_029), "KRWs", "en-US")).toBe("1.99M");
        expect(fmtAxisMcap(W(120_000_000), "KRWs", "en-US")).toBe("120M");
        expect(fmtAxisMcap(W(2_500), "KRWs", "en-US")).toBe("2.5K");
    });
    it("ETH market cap with 4 significant digits", () => {
        expect(fmtAxisMcap(2_058_000_000_000_000n, "ETH", "en-US")).toBe("0.002058");
        expect(fmtAxisMcap(1_234_000_000_000_000_000n, "WETH", "en-US")).toBe("1.234");
    });
    it("tiny prices write the leading zeros as a subscript count", () => {
        expect(fmtAxisPrice(1_921_000n, "en-US")).toBe("0.0\u2081\u20811921"); // 0.000000000001921
        expect(fmtAxisPrice(1_921_000n, "en-US")).toBe("0.0₁₁1921");
        expect(fmtAxisPrice(10n ** 13n * 5n, "en-US")).toBe("0.0₄5"); // 0.00005
        expect(fmtAxisPrice(10n ** 14n * 5n, "en-US")).toBe("0.0005"); // 3 zeros: plain
        expect(fmtAxisPrice(12_345n * 10n ** 14n, "en-US")).toBe("1.235");
    });
});

describe("W-T77: fmtWhen with the viewer's time zone", () => {
    const ms = Date.UTC(2026, 11, 1, 10, 38);
    it("withZone appends the UTC offset of that moment; without it nothing changes", () => {
        const zone = utcOffsetLabel(ms / 1000);
        expect(zone).toMatch(/^UTC([+-]\d{1,2}(:\d{2})?)?$/);
        for (const locale of ["ko-KR", "en-US"]) {
            const plain = fmtWhen(ms, locale);
            expect(plain).not.toContain("UTC");
            expect(fmtWhen(ms, locale, false, true)).toBe(`${plain} (${zone})`);
            expect(fmtWhen(ms, locale, true, true)).toBe(`${fmtWhen(ms, locale, true)} (${zone})`);
        }
    });
});
