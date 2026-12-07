import {describe, expect, it} from "vitest";
import {ChainBounds, checkCreate, createParams, CreateForm, DEFAULT_FORM, deadlineFor, derive, parseKrw, parsePct, rangeHints} from "./createOffering";
import {en} from "../copy/en";
import {ko} from "../copy/ko";
import {OFFERING_CONSTS} from "../contracts/offeringBoundsL1";

const E = 10n ** 18n;
// the deployed v3.2-L1 factory (chain values confirmed by the PM)
const B: ChainBounds = {
    guide: {minPrice: 1000n * E, maxPrice: 100_000n * E, minRaise: 5_000_000n * E, maxRaise: 500_000_000n * E, minWalletLimitBps: 10, maxWalletLimitBps: 3000},
    band: {maxUpfrontBps: 3000, minLockDuration: 3600n, maxLockDuration: 94_608_000n, maxLockCliff: 15_552_000n},
    minRaise: 500_000n * E,
    swapRoyaltyBps: 60,
    swapBurnBps: 30,
    offeringFeeBps: 750,
    maxNameBytes: 32,
};
const OK: CreateForm = {...DEFAULT_FORM, name: "노들 프로토콜", symbol: "nodl", price: "1,000", raiseTarget: "50000000", walletLimit: "5000000", minCommit: "10000"};
const err = (patch: Partial<CreateForm>) => checkCreate({...OK, ...patch}, B).errors;

describe("create form: units", () => {
    it("whole KRWs and percentages with two decimals", () => {
        expect(parseKrw("1,000")).toBe(1000n * E);
        expect(parseKrw("10.5")).toBeNull();
        expect(parseKrw("")).toBeNull();
        expect(parsePct("30")).toBe(3000);
        expect(parsePct("0.15")).toBe(15);
        expect(parsePct("12.5")).toBe(1250);
        expect(parsePct("1.234")).toBeNull();
    });
    it("a valid form gives the contract values (ticker normalized, days to seconds)", () => {
        const c = checkCreate(OK, B);
        expect(c.errors).toEqual({});
        expect(c.values).toMatchObject({symbol: "NODL", price: 1000n * E, durationSec: 86_400n, fBps: 6000, creatorTokenBps: 2000, cBps: 2500, vestingDuration: 1080n * 86_400n, proceedsUpfrontBps: 3000, proceedsLockDuration: 365n * 86_400n, proceedsLockCliff: 30n * 86_400n, sponsorBurnBps: 0, withSponsorship: false});
    });
});

describe("create form: ranges (the PM's acceptance cases)", () => {
    it("price 999 is refused, 1,000 and 100,000 pass, 100,001 is refused", () => {
        expect(err({price: "999"}).price).toBeDefined();
        expect(err({price: "1000"}).price).toBeUndefined();
        expect(err({price: "100000", raiseTarget: "500000000", walletLimit: "5000000"}).price).toBeUndefined();
        expect(err({price: "100001"}).price).toBeDefined();
    });
    it("upfront 31% is refused, 30% passes", () => {
        expect(err({upfrontPct: "31"}).upfrontPct).toBeDefined();
        expect(err({upfrontPct: "30"}).upfrontPct).toBeUndefined();
    });
    it("11 hours is refused, 12 and 48 pass, 49 is refused (codegen MIN/MAX_DURATION)", () => {
        expect(OFFERING_CONSTS.MIN_DURATION).toBe(12n * 3600n);
        expect(err({durationHours: "11"}).durationHours).toBeDefined();
        expect(err({durationHours: "12"}).durationHours).toBeUndefined();
        expect(err({durationHours: "48"}).durationHours).toBeUndefined();
        expect(err({durationHours: "49"}).durationHours).toBeDefined();
    });
    it("a lock cliff longer than the lock is refused; the band limits apply", () => {
        expect(err({lockValue: "10", lockCliffValue: "11"}).lockCliffValue).toBeDefined();
        expect(err({lockValue: "10", lockCliffValue: "10"}).lockCliffValue).toBeUndefined();
        expect(err({lockValue: "1", lockUnit: "hour", lockCliffValue: "0"}).lockValue).toBeUndefined();
        expect(err({lockValue: "59", lockUnit: "hour", lockCliffValue: "0"}).lockValue).toBeUndefined();
        expect(err({lockValue: "0", lockUnit: "hour", lockCliffValue: "0"}).lockValue).toBeDefined();
        expect(err({lockValue: "1096"}).lockValue).toBeDefined();
        expect(err({lockValue: "365", lockCliffValue: "181"}).lockCliffValue).toBeDefined();
        expect(err({lockValue: "365", lockCliffValue: "180"}).lockCliffValue).toBeUndefined();
    });
    it("raise target and the wallet limit band (0.1%–30% of the target)", () => {
        expect(err({raiseTarget: "4999999"}).raiseTarget).toBeDefined();
        expect(err({raiseTarget: "500000001"}).raiseTarget).toBeDefined();
        expect(err({walletLimit: "49999"}).walletLimit).toBeDefined();
        expect(err({walletLimit: "50000", minCommit: "10000"}).walletLimit).toBeUndefined();
        expect(err({walletLimit: "15000000"}).walletLimit).toBeUndefined();
        expect(err({walletLimit: "15000001"}).walletLimit).toBeDefined();
    });
    it("min commit must be > 0 and not above the wallet limit", () => {
        expect(err({minCommit: "0"}).minCommit).toBeDefined();
        expect(err({minCommit: "5000001"}).minCommit).toBeDefined();
        expect(err({minCommit: "5000000"}).minCommit).toBeUndefined();
    });
    it("allocation bands and the cross condition f + issuer + c x f <= 100%", () => {
        expect(err({salePct: "49.99"}).salePct).toBeDefined();
        expect(err({issuerPct: "30.01"}).issuerPct).toBeDefined();
        expect(err({lpPct: "14"}).lpPct).toBeDefined();
        // 70 + 30 + 30 x 0.7 = 121%
        expect(err({salePct: "70", issuerPct: "30", lpPct: "30"}).allocation).toBeDefined();
        // 60 + 20 + 25 x 0.6 = 95%
        expect(err({}).allocation).toBeUndefined();
    });
    it("vesting: codegen bounds, cliff at least the minimum and not longer than the duration", () => {
        expect(err({vestingDays: "359"}).vestingDays).toBeDefined();
        expect(err({vestingDays: "1441"}).vestingDays).toBeDefined();
        expect(err({vestingCliffDays: "89"}).vestingCliffDays).toBeDefined();
        expect(err({vestingDays: "360", vestingCliffDays: "361"}).vestingCliffDays).toBeDefined();
    });
    it("sponsorship burn share only checked when sponsorship is on", () => {
        expect(err({withSponsorship: false, sponsorBurnPct: "99"}).sponsorBurnPct).toBeUndefined();
        expect(err({withSponsorship: true, sponsorBurnPct: "20.01"}).sponsorBurnPct).toBeDefined();
        expect(checkCreate({...OK, withSponsorship: true, sponsorBurnPct: "10"}, B).values?.sponsorBurnBps).toBe(1000);
    });
    it("ticker rule (L0's) and the name byte limit", () => {
        expect(err({symbol: "NO DL"}).symbol).toBeDefined();
        expect(err({symbol: "ＮＯＤＬ"}).symbol).toBeUndefined();
        expect(err({name: "가".repeat(11)}).name).toBeDefined();
    });
});

describe("create form: derived values and parameters", () => {
    it("quantity, supply, shares and the proceeds split when the target is met", () => {
        const v = checkCreate(OK, B).values!;
        const d = derive(v, B);
        expect(d.qSale).toBe(50_000n * E);
        expect(d.lpTokenBps).toBe(1500);
        expect(d.alloc.creator).toBe((d.alloc.supply * 2000n) / 10_000n);
        expect(d.proceeds.platform).toBe(3_750_000n * E);
        expect(d.proceeds.upfront + d.proceeds.locked + d.proceeds.krwSeed + d.proceeds.platform).toBe(50_000_000n * E);
        expect(d.proceeds.upfront).toBe((d.proceeds.issuer * 3000n) / 10_000n);
    });
    it("deadline: chosen hours + 60 s from the chain time, never past MAX_DURATION", () => {
        expect(deadlineFor(1_000n, 12n * 3600n)).toBe(1_000n + 12n * 3600n + 60n);
        expect(deadlineFor(1_000n, 48n * 3600n)).toBe(1_000n + 48n * 3600n);
    });
    it("CreateParams: tier L1, transfer lock 0, holding cap 0, royalty / burn from the FeeRouter table", () => {
        const p = createParams(checkCreate(OK, B).values!, B, 123n);
        expect(p).toMatchObject({tier: 1, transferLockDuration: 0n, holdingCapBps: 0, swapRoyaltyBps: 60, swapBurnBps: 30, deadline: 123n, tokenSymbol: "NODL", refundMode: 0});
    });
});

describe("revert table", async () => {
    const {ko} = await import("../copy/ko");
    const abis = await import("../contracts/abisV3L1");
    it("every mapped name is an error of the factory or a contract it deploys", () => {
        const names = new Set(
            [...abis.MapaeFactoryL1Abi, ...abis.OfferingL1Abi, ...abis.MapaeVestingL1Abi, ...abis.ProceedsLockAbi].filter((x) => x.type === "error").map((x) => (x as {name: string}).name)
        );
        for (const k of Object.keys(ko.offeringCreate.revert)) if (k !== "unknown") expect(names.has(k), k).toBe(true);
    });
});

describe("W-T40: v3.3-L1 offering fee 0", () => {
    it("derive gives platform 0 KRWs and the rest to the issuer (rows stay, showing 0)", () => {
        const c = checkCreate(OK, {...B, offeringFeeBps: 0});
        const d = derive(c.values!, {...B, offeringFeeBps: 0});
        expect(d.proceeds.platform).toBe(0n);
        expect(d.proceeds.upfront + d.proceeds.locked + d.proceeds.krwSeed).toBe(d.proceeds.raised);
    });
});

describe("W-T81: allowed ranges shown up front", () => {
    it("price and raise target hints name both bounds from the fixture", () => {
        const h = rangeHints(DEFAULT_FORM, B, en);
        expect(h.price).toBe("Allowed: 1,000 KRWs to 100,000 KRWs");
        expect(h.raiseTarget).toContain("5,000,000 KRWs");
        expect(h.raiseTarget).toContain("500,000,000 KRWs");
        expect(h.durationHours).toBe(en.offeringCreate.hintRange(en.offering.hours(String(OFFERING_CONSTS.MIN_DURATION / 3600n)), en.offering.hours(String(OFFERING_CONSTS.MAX_DURATION / 3600n))));
        expect(rangeHints(DEFAULT_FORM, B).price).toBe("허용 범위: 1,000 KRWs–100,000 KRWs");
    });
    it("the raise floor is the larger of guide.minRaise and the factory minRaise", () => {
        const h = rangeHints(DEFAULT_FORM, {...B, minRaise: 9_000_000n * E}, en);
        expect(h.raiseTarget).toContain("9,000,000 KRWs");
    });
    it("wallet limit: 'set the target first' until the raise target is valid, then the % and KRWs range", () => {
        expect(rangeHints({...OK, raiseTarget: ""}, B, en).walletLimit).toBe(en.offeringCreate.hintWalletLimitFirst);
        expect(rangeHints({...OK, raiseTarget: "abc"}, B, en).walletLimit).toBe(en.offeringCreate.hintWalletLimitFirst);
        // parses but out of range: still no range, checkCreate gives no wallet-limit range error either
        expect(rangeHints({...OK, raiseTarget: "1000"}, B, en).walletLimit).toBe(en.offeringCreate.hintWalletLimitFirst);
        expect(rangeHints({...OK, raiseTarget: "10,000,000"}, B, en).walletLimit).toBe("0.1% to 30% of the target (10,000–3,000,000 KRWs)");
        expect(rangeHints({...OK, raiseTarget: "10,000,000"}, B).walletLimit).toBe("모금 목표의 0.1–30% (10,000–3,000,000 KRWs)");
    });
    it("hint and range error always name the same lo and hi", () => {
        const cases: Partial<CreateForm>[] = [
            {price: "999"}, {price: "100001"},
            {raiseTarget: "4999999"}, {raiseTarget: "500000001"},
            {durationHours: "1"}, {durationHours: "999"},
            {salePct: "0"}, {salePct: "100"},
            {issuerPct: "100"},
            {lpPct: "0"}, {lpPct: "100"},
            {vestingDays: "0"}, {vestingDays: "999999"},
            {upfrontPct: "99"},
            {lockValue: "0"}, {lockValue: "999999"},
            {withSponsorship: true, sponsorBurnPct: "99"},
        ];
        for (const copy of [en, ko]) {
            for (const patch of cases) {
                const f = {...OK, ...patch};
                const k = (Object.keys(patch) as (keyof CreateForm)[]).find((x) => x !== "withSponsorship")!;
                const error = checkCreate(f, B, copy).errors[k];
                const hint = rangeHints(f, B, copy)[k];
                expect(error, `${k} ${JSON.stringify(patch)}`).toBeDefined();
                // recover lo / hi from the hint by building both strings from one pair of markers
                const [lo, hi] = splitRange(copy.offeringCreate.hintRange("\u0001", "\u0002"), hint!);
                expect(error).toBe(copy.offeringCreate.err.range(lo, hi));
            }
        }
    });
    it("lock cliff: the 'up to' hint and the 'at most' error name the same maximum", () => {
        const f = {...OK, lockCliffValue: "999999"};
        for (const copy of [en, ko]) {
            const max = splitOne(copy.offeringCreate.hintAtMost("\u0001"), rangeHints(f, B, copy).lockCliffValue!);
            expect(checkCreate(f, B, copy).errors.lockCliffValue).toBe(copy.offeringCreate.err.atMost(max));
        }
    });
    it("wallet limit: the hint and the error carry the same four values", () => {
        const f = {...OK, raiseTarget: "10000000", walletLimit: "1"};
        expect(checkCreate(f, B, en).errors.walletLimit).toBe(en.offeringCreate.err.walletLimit("0.1", "30", "10,000", "3,000,000"));
        expect(rangeHints(f, B, en).walletLimit).toBe(en.offeringCreate.hintWalletLimit("0.1", "30", "10,000", "3,000,000"));
    });
});

/** "prefix<lo>mid<hi>suffix" template (markers \u0001, \u0002) applied backwards to a real string. */
function splitRange(template: string, text: string): [string, string] {
    const [prefix, rest] = template.split("\u0001");
    const [mid, suffix] = rest.split("\u0002");
    const body = text.slice(prefix.length, text.length - suffix.length);
    // lo and hi may contain the separator's characters, so try every split point that fits
    for (let i = body.indexOf(mid); i !== -1; i = body.indexOf(mid, i + 1)) {
        const lo = body.slice(0, i);
        const hi = body.slice(i + mid.length);
        if (template.replace("\u0001", lo).replace("\u0002", hi) === text && lo !== "" && hi !== "") return [lo, hi];
    }
    throw new Error(`no split for ${text}`);
}
function splitOne(template: string, text: string): string {
    const [prefix, suffix] = template.split("\u0001");
    return text.slice(prefix.length, text.length - suffix.length);
}
