// The "open the first-time guide" function (W-T78). Kept apart from TryGuide.tsx so that
// useWalletConnect, which the waitlist page also uses, can read it without importing the modal.
// null when the flag is off or no provider is mounted: callers then keep their old behaviour.
import {createContext, useContext} from "react";

/** reason "noWallet": opened because "Connect wallet" found no wallet, so the guide says so (W-T80). */
export type OpenTryGuide = (o?: {reason?: "noWallet"}) => void;

export const TryGuideCtx = createContext<OpenTryGuide | null>(null);

/** Opens the first-time guide, or null when it is not available. */
export function useTryGuide() {
    return useContext(TryGuideCtx);
}
