// Build-time feature flags (W-T78). Every VITE_FEATURE_* value is read here and nowhere else.
// Without the variables the app behaves as before.

/** On only for the exact string "1". */
export function parseOn(raw: string | undefined): boolean {
    return raw === "1";
}

/** The value when it is a well-formed https URL, otherwise null (http and anything else is refused). */
export function parseHttpsUrl(raw: string | undefined): string | null {
    if (!raw) return null;
    try {
        return new URL(raw).protocol === "https:" ? raw : null;
    } catch {
        return null;
    }
}

export const FLAGS = {
    /** The first-time guide (TryGuide) and the places that open it. */
    tryGuide: parseOn(import.meta.env.VITE_FEATURE_TRY_GUIDE),
    /** Where the waitlist page links to the app, or null for no link. */
    waitlistAppLink: parseHttpsUrl(import.meta.env.VITE_FEATURE_WAITLIST_APP_LINK),
};
