import {describe, expect, it} from "vitest";
import {RELATED, showError} from "./offeringNewErrors";

describe("showError (offering form)", () => {
    const base = {showAll: false, touchedSelf: false, touchedRelated: false, empty: true};
    it("empty field, only a related field touched: hint stays, no error", () => {
        expect(showError({...base, touchedRelated: true})).toBe(false);
    });
    it("empty field the user edited and cleared: error", () => {
        expect(showError({...base, touchedSelf: true})).toBe(true);
        expect(showError({...base, touchedSelf: true, touchedRelated: true})).toBe(true);
    });
    it("filled field, only a related field touched: error (W-T36)", () => {
        expect(showError({...base, touchedRelated: true, empty: false})).toBe(true);
    });
    it("after Next: always", () => {
        expect(showError({...base, showAll: true})).toBe(true);
        expect(showError({...base, showAll: true, empty: false})).toBe(true);
    });
    it("nothing touched: no error, empty or filled (defaults)", () => {
        expect(showError(base)).toBe(false);
        expect(showError({...base, empty: false})).toBe(false);
    });
    it("the per-wallet limit follows the raise target", () => {
        expect(RELATED.walletLimit).toContain("raiseTarget");
    });
});
