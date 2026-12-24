import {expect, it} from "vitest";
import {offeringPoll} from "./offeringPoll";

it("slows unavailable reads and resumes normal cadence after recovery", () => {
    const interval = (data: unknown, status = "success") => offeringPoll.refetchInterval({state: {data, status}});
    expect(offeringPoll.refetchIntervalInBackground).toBe(false);
    expect(offeringPoll.retry).toBe(0);
    expect(interval(null)).toBe(60_000);
    expect(interval({}, "error")).toBe(60_000);
    expect(interval({})).toBe(15_000);
});
