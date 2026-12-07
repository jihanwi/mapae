// Offering create form (W-T34): parsing, range checks and derived values. Pure. Bounds are never
// written here: factory bands (guide, proceedsBand, minRaise) come from the chain, contract
// constants from codegen (contracts/offeringBoundsL1.ts), the default royalty / burn from the
// FeeRouter tier table. Every check mirrors the contract that would revert on it.
import {ko, type Copy} from "../copy/ko";
import {MAPAEVESTING_CONSTS, OFFERING_CONSTS, SPONSORSHIP_CONSTS} from "../contracts/offeringBoundsL1";
import {utf8ByteLength} from "./bytes";
import {isStandardTicker, normalizeTicker} from "./ticker";
import {allocationOf, BPS, lpTokenBpsOf, proceedsOf, qSaleOf, WAD} from "./offeringMath";

export type CreateForm = {
    name: string;
    symbol: string;
    /** KRWs per token, whole KRWs */
    price: string;
    raiseTarget: string;
    durationHours: string;
    walletLimit: string;
    minCommit: string;
    refundMode: "all" | "partial";
    /** percentages with up to 2 decimals */
    salePct: string;
    issuerPct: string;
    /** share of the raise seeded into the pool (Offering cBps) */
    lpPct: string;
    vestingDays: string;
    vestingCliffDays: string;
    withSponsorship: boolean;
    sponsorBurnPct: string;
    upfrontPct: string;
    lockValue: string;
    lockUnit: "day" | "hour";
    lockCliffValue: string;
    lockCliffUnit: "day" | "hour";
};

export type ChainBounds = {
    guide: {minPrice: bigint; maxPrice: bigint; minRaise: bigint; maxRaise: bigint; minWalletLimitBps: number; maxWalletLimitBps: number};
    band: {maxUpfrontBps: number; minLockDuration: bigint; maxLockDuration: bigint; maxLockCliff: bigint};
    /** factory minRaise (Offering invariant 5) */
    minRaise: bigint;
    /** FeeRouter tier L1 table: default per-pool royalty / burn and the offering fee */
    swapRoyaltyBps: number;
    swapBurnBps: number;
    offeringFeeBps: number;
    /** name length limit (bytes); the L0 rule (CurveFactory.MAX_NAME_BYTES) */
    maxNameBytes: number;
};

export const DEFAULT_FORM: CreateForm = {
    name: "",
    symbol: "",
    price: "",
    raiseTarget: "",
    durationHours: "24",
    walletLimit: "",
    minCommit: "",
    refundMode: "all",
    salePct: "60",
    issuerPct: "20",
    lpPct: "25",
    vestingDays: "1080",
    vestingCliffDays: "180",
    withSponsorship: false,
    sponsorBurnPct: "10",
    upfrontPct: "30",
    lockValue: "365",
    lockUnit: "day",
    lockCliffValue: "30",
    lockCliffUnit: "day",
};

const DAY = 86_400n;
const HOUR = 3_600n;

/** Whole KRWs ("1,000" ok) -> wei; null when empty or not a whole number. */
export function parseKrw(s: string): bigint | null {
    const t = s.replace(/,/g, "").trim();
    return /^\d{1,15}$/.test(t) ? BigInt(t) * WAD : null;
}
/** Percent with up to 2 decimals -> bps; null otherwise. */
export function parsePct(s: string): number | null {
    const t = s.trim();
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
    const [i, f = ""] = t.split(".");
    return Number(i) * 100 + Number(f.padEnd(2, "0"));
}
/** Whole number (days, hours) -> bigint; null otherwise. */
export function parseWhole(s: string): bigint | null {
    const t = s.trim();
    return /^\d{1,6}$/.test(t) ? BigInt(t) : null;
}
const unitSec = (u: "day" | "hour") => (u === "day" ? DAY : HOUR);

const krwText = (wei: bigint, copy: Copy) => (wei / WAD).toLocaleString(copy.locale);
const pctText = (bps: bigint | number) => String(Number(bps) / 100);
const daysText = (sec: bigint, copy: Copy) =>
    sec % DAY === 0n ? copy.offering.days((sec / DAY).toLocaleString(copy.locale)) : copy.offering.hours((sec / HOUR).toLocaleString(copy.locale));

type Pair = readonly [lo: string, hi: string];

/** The lo / hi texts of every ranged field, built once (W-T81). checkCreate's range errors and
 *  rangeHints both read them from here, so the hint shown up front and the error shown after a
 *  wrong value can never name different bounds. Numbers come from `b` and the codegen constants. */
function boundTexts(b: ChainBounds, copy: Copy) {
    const minRaise = b.guide.minRaise > b.minRaise ? b.guide.minRaise : b.minRaise;
    const minH = OFFERING_CONSTS.MIN_DURATION / HOUR;
    const maxH = OFFERING_CONSTS.MAX_DURATION / HOUR;
    const V = MAPAEVESTING_CONSTS;
    const krwPair = (lo: bigint, hi: bigint): Pair => [`${krwText(lo, copy)} KRWs`, `${krwText(hi, copy)} KRWs`];
    const pctPair = (lo: bigint | number, hi: bigint | number): Pair => [`${pctText(lo)}%`, `${pctText(hi)}%`];
    return {
        minRaise,
        minH,
        maxH,
        price: krwPair(b.guide.minPrice, b.guide.maxPrice),
        raiseTarget: krwPair(minRaise, b.guide.maxRaise),
        durationHours: [copy.offering.hours(String(minH)), copy.offering.hours(String(maxH))] as Pair,
        salePct: pctPair(OFFERING_CONSTS.MIN_F_BPS, OFFERING_CONSTS.MAX_F_BPS),
        issuerPct: pctPair(OFFERING_CONSTS.MIN_CREATOR_TOKEN_BPS, OFFERING_CONSTS.MAX_CREATOR_TOKEN_BPS),
        lpPct: pctPair(OFFERING_CONSTS.MIN_C_BPS, OFFERING_CONSTS.MAX_C_BPS),
        vestingDays: [daysText(V.MIN_VESTING_DURATION, copy), daysText(V.MAX_VESTING_DURATION, copy)] as Pair,
        sponsorBurnPct: pctPair(0, SPONSORSHIP_CONSTS.MAX_BURN_SHARE_BPS),
        upfrontPct: pctPair(0, b.band.maxUpfrontBps),
        lockValue: [daysText(b.band.minLockDuration, copy), daysText(b.band.maxLockDuration, copy)] as Pair,
        lockCliffMax: daysText(b.band.maxLockCliff, copy),
    };
}

/** Per-wallet limit band for a raise target: the wei bounds and the four texts the copy takes. */
function walletBand(raise: bigint, b: ChainBounds, copy: Copy) {
    const lo = (raise * BigInt(b.guide.minWalletLimitBps)) / BPS;
    const hi = (raise * BigInt(b.guide.maxWalletLimitBps)) / BPS;
    const texts = [pctText(b.guide.minWalletLimitBps), pctText(b.guide.maxWalletLimitBps), krwText(lo, copy), krwText(hi, copy)] as const;
    return {lo, hi, texts};
}

/** Allowed ranges shown under each input before anything is typed (W-T81). Same bounds as
 *  checkCreate's errors; the per-wallet limit is a share of the raise target, so its range only
 *  appears once the target itself parses and is in range. */
export function rangeHints(f: CreateForm, b: ChainBounds, copy: Copy = ko): Partial<Record<keyof CreateForm, string>> {
    const t = copy.offeringCreate;
    const T = boundTexts(b, copy);
    const raise = parseKrw(f.raiseTarget);
    const raiseOk = raise !== null && raise >= T.minRaise && raise <= b.guide.maxRaise;
    return {
        price: t.hintRange(...T.price),
        raiseTarget: t.hintRange(...T.raiseTarget),
        durationHours: t.hintRange(...T.durationHours),
        walletLimit: raiseOk ? t.hintWalletLimit(...walletBand(raise, b, copy).texts) : t.hintWalletLimitFirst,
        salePct: t.hintRange(...T.salePct),
        issuerPct: t.hintRange(...T.issuerPct),
        lpPct: t.hintRange(...T.lpPct),
        vestingDays: t.hintRange(...T.vestingDays),
        upfrontPct: t.hintRange(...T.upfrontPct),
        lockValue: t.hintRange(...T.lockValue),
        lockCliffValue: t.hintAtMost(T.lockCliffMax),
        sponsorBurnPct: t.hintRange(...T.sponsorBurnPct),
    };
}

export type Values = {
    name: string;
    symbol: string;
    price: bigint;
    raiseTarget: bigint;
    durationSec: bigint;
    walletLimit: bigint;
    minCommit: bigint;
    refundMode: 0 | 1;
    fBps: number;
    creatorTokenBps: number;
    cBps: number;
    vestingDuration: bigint;
    vestingCliff: bigint;
    withSponsorship: boolean;
    sponsorBurnBps: number;
    proceedsUpfrontBps: number;
    proceedsLockDuration: bigint;
    proceedsLockCliff: bigint;
};

export type Check = {errors: Partial<Record<keyof CreateForm | "allocation", string>>; values: Values | null};

/** Every field checked against the contract's rule; `values` only when there is no error. */
/** W-T41: messages in `copy`'s language (the screen passes useCopy(); Korean when omitted). */
export function checkCreate(f: CreateForm, b: ChainBounds, copy: Copy = ko): Check {
    const e: Check["errors"] = {};
    const t = copy.offeringCreate.err;
    const T = boundTexts(b, copy);
    const range = (p: Pair) => t.range(p[0], p[1]);

    const name = f.name.trim();
    if (name === "") e.name = t.required;
    else if (utf8ByteLength(name) > b.maxNameBytes) e.name = t.nameBytes(b.maxNameBytes);
    const symbol = normalizeTicker(f.symbol);
    if (symbol === "") e.symbol = t.required;
    else if (!isStandardTicker(symbol)) e.symbol = t.ticker;

    const price = parseKrw(f.price);
    if (price === null) e.price = t.wholeKrw;
    else if (price < b.guide.minPrice || price > b.guide.maxPrice) e.price = range(T.price);

    const raise = parseKrw(f.raiseTarget);
    const minRaise = T.minRaise;
    if (raise === null) e.raiseTarget = t.wholeKrw;
    else if (raise < minRaise || raise > b.guide.maxRaise) e.raiseTarget = range(T.raiseTarget);
    else if (price !== null && qSaleOf(raise, price) === 0n) e.raiseTarget = t.zeroQuantity;

    const hours = parseWhole(f.durationHours);
    if (hours === null) e.durationHours = t.whole;
    else if (hours < T.minH || hours > T.maxH) e.durationHours = range(T.durationHours);

    const wl = parseKrw(f.walletLimit);
    if (wl === null) e.walletLimit = t.wholeKrw;
    else if (raise !== null && !e.raiseTarget) {
        const band = walletBand(raise, b, copy);
        if (wl < band.lo || wl > band.hi) e.walletLimit = t.walletLimit(...band.texts);
    }
    const mc = parseKrw(f.minCommit);
    if (mc === null || mc === 0n) e.minCommit = t.minCommitPositive;
    else if (wl !== null && mc > wl) e.minCommit = t.minCommitOverLimit;

    const fBps = parsePct(f.salePct);
    const cr = parsePct(f.issuerPct);
    const c = parsePct(f.lpPct);
    if (fBps === null) e.salePct = t.pct;
    else if (fBps < OFFERING_CONSTS.MIN_F_BPS || fBps > OFFERING_CONSTS.MAX_F_BPS) e.salePct = range(T.salePct);
    if (cr === null) e.issuerPct = t.pct;
    else if (cr < OFFERING_CONSTS.MIN_CREATOR_TOKEN_BPS || cr > OFFERING_CONSTS.MAX_CREATOR_TOKEN_BPS) e.issuerPct = range(T.issuerPct);
    if (c === null) e.lpPct = t.pct;
    else if (c < OFFERING_CONSTS.MIN_C_BPS || c > OFFERING_CONSTS.MAX_C_BPS) e.lpPct = range(T.lpPct);
    // Offering: f + creator + (c x f) must fit in 100% of the supply
    if (fBps !== null && cr !== null && c !== null && !e.salePct && !e.issuerPct && !e.lpPct) {
        const sum = BigInt(fBps) + BigInt(cr) + lpTokenBpsOf(c, fBps);
        if (sum > BPS) e.allocation = t.allocationSum(pctText(sum));
    }

    const vd = parseWhole(f.vestingDays);
    const vc = parseWhole(f.vestingCliffDays);
    const V = MAPAEVESTING_CONSTS;
    if (vd === null) e.vestingDays = t.whole;
    else if (vd * DAY < V.MIN_VESTING_DURATION || vd * DAY > V.MAX_VESTING_DURATION) e.vestingDays = range(T.vestingDays);
    if (vc === null) e.vestingCliffDays = t.whole;
    else if (vc * DAY < V.MIN_CLIFF) e.vestingCliffDays = t.atLeast(daysText(V.MIN_CLIFF, copy));
    else if (vd !== null && vc > vd) e.vestingCliffDays = t.cliffOverDuration;

    const burn = parsePct(f.sponsorBurnPct);
    if (f.withSponsorship) {
        if (burn === null) e.sponsorBurnPct = t.pct;
        else if (burn > SPONSORSHIP_CONSTS.MAX_BURN_SHARE_BPS) e.sponsorBurnPct = range(T.sponsorBurnPct);
    }

    const up = parsePct(f.upfrontPct);
    if (up === null) e.upfrontPct = t.pct;
    else if (up > b.band.maxUpfrontBps) e.upfrontPct = range(T.upfrontPct);
    const lv = parseWhole(f.lockValue);
    const lockSec = lv === null ? null : lv * unitSec(f.lockUnit);
    if (lockSec === null) e.lockValue = t.whole;
    else if (lockSec < b.band.minLockDuration || lockSec > b.band.maxLockDuration) e.lockValue = range(T.lockValue);
    const lcv = parseWhole(f.lockCliffValue);
    const lockCliff = lcv === null ? null : lcv * unitSec(f.lockCliffUnit);
    if (lockCliff === null) e.lockCliffValue = t.whole;
    else if (lockCliff > b.band.maxLockCliff) e.lockCliffValue = t.atMost(T.lockCliffMax);
    else if (lockSec !== null && lockCliff > lockSec) e.lockCliffValue = t.cliffOverLock;

    if (Object.keys(e).length > 0) return {errors: e, values: null};
    return {
        errors: e,
        values: {
            name,
            symbol,
            price: price!,
            raiseTarget: raise!,
            durationSec: hours! * HOUR,
            walletLimit: wl!,
            minCommit: mc!,
            refundMode: f.refundMode === "all" ? 0 : 1,
            fBps: fBps!,
            creatorTokenBps: cr!,
            cBps: c!,
            vestingDuration: vd! * DAY,
            vestingCliff: vc! * DAY,
            withSponsorship: f.withSponsorship,
            sponsorBurnBps: f.withSponsorship ? burn! : 0,
            proceedsUpfrontBps: up!,
            proceedsLockDuration: lockSec!,
            proceedsLockCliff: lockCliff!,
        },
    };
}

/** Numbers shown next to the form, as the contract would compute them when fully sold. */
export function derive(v: Values, b: ChainBounds) {
    const qSale = qSaleOf(v.raiseTarget, v.price);
    const alloc = allocationOf(qSale, v);
    const proceeds = proceedsOf(v.raiseTarget, {...v, offeringFeeBps: b.offeringFeeBps, hasLock: true}, qSale);
    return {qSale, alloc, proceeds, lpTokenBps: Number(lpTokenBpsOf(v.cBps, v.fBps))};
}

/** Deadline sent with the transaction, from the chain's latest block time: the chosen hours plus a
 *  60 s margin for the block that includes it, never past MAX_DURATION from that time (Offering
 *  checks MIN_DURATION <= deadline - block.timestamp <= MAX_DURATION). */
export function deadlineFor(latestTs: bigint, durationSec: bigint): bigint {
    const want = latestTs + durationSec + 60n;
    const cap = latestTs + OFFERING_CONSTS.MAX_DURATION;
    return want < cap ? want : cap;
}

/** MapaeFactory.CreateParams (tier L1, transfer lock 0, holding cap 0: owner decision). */
export function createParams(v: Values, b: ChainBounds, deadline: bigint) {
    return {
        tokenName: v.name,
        tokenSymbol: v.symbol,
        price: v.price,
        raiseTarget: v.raiseTarget,
        deadline,
        walletLimit: v.walletLimit,
        minCommit: v.minCommit,
        fBps: v.fBps,
        cBps: v.cBps,
        creatorTokenBps: v.creatorTokenBps,
        swapRoyaltyBps: b.swapRoyaltyBps,
        swapBurnBps: b.swapBurnBps,
        tier: 1,
        refundMode: v.refundMode,
        transferLockDuration: 0n,
        holdingCapBps: 0,
        sponsorBurnBps: v.sponsorBurnBps,
        vestingDuration: v.vestingDuration,
        vestingCliff: v.vestingCliff,
        withSponsorship: v.withSponsorship,
        proceedsUpfrontBps: v.proceedsUpfrontBps,
        proceedsLockDuration: v.proceedsLockDuration,
        proceedsLockCliff: v.proceedsLockCliff,
    } as const;
}
