import {describe, expect, it} from "vitest";
import {infoCreatedTs, infoShowsStart} from "./tokenInfo";

describe("token info tab (W-T84)", () => {
    it("created time comes from the summary list row, case-insensitive", () => {
        const list = [{curve: "0xAbC", createdTs: "1700000000"}];
        expect(infoCreatedTs(list, "0xabc")).toBe(1_700_000_000);
        expect(infoCreatedTs(list, "0xdef")).toBeUndefined();
        expect(infoCreatedTs(undefined, "0xabc")).toBeUndefined();
        expect(infoCreatedTs([{curve: "0xabc", createdTs: ""}], "0xabc")).toBeUndefined();
    });
    it("start row: not started yet, or started clearly after creation", () => {
        expect(infoShowsStart({started: false, startSec: 2000, createdTs: undefined})).toBe(true);
        expect(infoShowsStart({started: true, startSec: 5000, createdTs: 1000})).toBe(true);
        expect(infoShowsStart({started: true, startSec: 1030, createdTs: 1000})).toBe(false); // immediate start
        expect(infoShowsStart({started: true, startSec: 5000, createdTs: undefined})).toBe(false);
        expect(infoShowsStart({started: true, startSec: 0, createdTs: 1000})).toBe(false);
    });
});
