// What "Connect wallet" does when the browser has no wallet at all (W-T80). Pure, so the order is
// tested without rendering the hook: mobile always wins (the "open in a wallet app" modal), then a
// caller's own handler, then the first-time guide, and the toast is the last resort.
export type NoWalletAction = "openInApp" | "override" | "guide" | "toast";

export function noWalletAction(i: {mobile: boolean; hasOverride: boolean; hasGuide: boolean}): NoWalletAction {
    if (i.mobile) return "openInApp";
    if (i.hasOverride) return "override";
    if (i.hasGuide) return "guide";
    return "toast";
}
