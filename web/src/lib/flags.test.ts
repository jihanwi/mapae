import {describe, expect, it} from "vitest";
import {parseHttpsUrl, parseOn} from "./flags";

describe("parseOn", () => {
    it("is off without a value", () => {
        expect(parseOn(undefined)).toBe(false);
        expect(parseOn("")).toBe(false);
    });
    it('is off for "0" and other values', () => {
        expect(parseOn("0")).toBe(false);
        expect(parseOn("true")).toBe(false);
        expect(parseOn(" 1")).toBe(false);
    });
    it('is on for "1"', () => {
        expect(parseOn("1")).toBe(true);
    });
});

describe("parseHttpsUrl", () => {
    it("is null without a value", () => {
        expect(parseHttpsUrl(undefined)).toBeNull();
        expect(parseHttpsUrl("")).toBeNull();
    });
    it('is null for "0" and "1"', () => {
        expect(parseHttpsUrl("0")).toBeNull();
        expect(parseHttpsUrl("1")).toBeNull();
    });
    it("refuses http", () => {
        expect(parseHttpsUrl("http://example.com")).toBeNull();
    });
    it("refuses other schemes and bare hosts", () => {
        expect(parseHttpsUrl("javascript:alert(1)")).toBeNull();
        expect(parseHttpsUrl("example.com")).toBeNull();
    });
    it("accepts https", () => {
        expect(parseHttpsUrl("https://example.com")).toBe("https://example.com");
        expect(parseHttpsUrl("https://mapae-gasok-7k2.vercel.app/offerings")).toBe("https://mapae-gasok-7k2.vercel.app/offerings");
    });
});
