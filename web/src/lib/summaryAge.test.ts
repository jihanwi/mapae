import {expect, it} from "vitest";
import {nextSummaryRead, summaryAge} from "./summaryAge";

it("labels delayed public stats and retires them at the deadline", () => {
    const data = {asOf: 1, staleAt: 900001, expiresAt: 1080001, indexedBlock: "1", indexedTs: "1", curves: {}};
    expect(summaryAge(data, 900000)).toBe("snapshot");
    expect(summaryAge(data, 900001)).toBe("stale");
    expect(summaryAge(data, 1080001)).toBe("expired");
    expect(nextSummaryRead(data, 1)).toBe(960000);
    expect(nextSummaryRead(data, 960001)).toBe(60000);
    expect(nextSummaryRead(undefined, 0)).toBe(false);
});
