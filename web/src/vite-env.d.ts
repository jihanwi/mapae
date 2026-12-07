/// <reference types="vite/client" />

// Build-time feature flags, read only in lib/flags.ts (W-T78).
interface ImportMetaEnv {
    /** "1" turns on the first-time guide (TryGuide). */
    readonly VITE_FEATURE_TRY_GUIDE?: string;
    /** An https URL: the waitlist page links to the app at this address. */
    readonly VITE_FEATURE_WAITLIST_APP_LINK?: string;
}
