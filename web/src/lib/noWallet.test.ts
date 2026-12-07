import {describe, expect, it} from "vitest";
import {noWalletAction} from "./noWallet";

describe("noWalletAction", () => {
    it("mobile opens the wallet-app modal, whatever else is available", () => {
        expect(noWalletAction({mobile: true, hasOverride: true, hasGuide: true})).toBe("openInApp");
        expect(noWalletAction({mobile: true, hasOverride: false, hasGuide: false})).toBe("openInApp");
    });
    it("desktop with a caller handler uses the handler, even when the guide exists", () => {
        expect(noWalletAction({mobile: false, hasOverride: true, hasGuide: true})).toBe("override");
        expect(noWalletAction({mobile: false, hasOverride: true, hasGuide: false})).toBe("override");
    });
    it("desktop without a handler opens the guide when it is available", () => {
        expect(noWalletAction({mobile: false, hasOverride: false, hasGuide: true})).toBe("guide");
    });
    it("desktop with neither falls back to the toast (flag off)", () => {
        expect(noWalletAction({mobile: false, hasOverride: false, hasGuide: false})).toBe("toast");
    });
});
