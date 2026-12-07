// The "open the first-time guide" function (W-T78). Kept apart from TryGuide.tsx so that
// useWalletConnect, which the waitlist page also uses, can read it without importing the modal.
// null when the flag is off or no provider is mounted: callers then keep their old behaviour.
import {createContext, useContext} from "react";

export const TryGuideCtx = createContext<(() => void) | null>(null);

/** Opens the first-time guide, or null when it is not available. */
export function useTryGuide() {
    return useContext(TryGuideCtx);
}
