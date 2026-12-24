// Changed together with vercel.json by a candidate overlay. No scheduling at runtime.
export const SUMMARY_MINUTES: 10 | 15 | 20 | 30 = 30;

export function timing(minutes: typeof SUMMARY_MINUTES, generatedAt: number, indexedTs: string | null) {
    const indexedAt = Number(indexedTs) * 1000;
    if (!Number.isSafeInteger(indexedAt) || indexedAt <= 0 || indexedAt > generatedAt + 60_000) return null;
    // A successful republish of an old cursor must not reset the displayed data age.
    const asOf = Math.min(indexedAt, generatedAt);
    const staleAt = asOf + minutes * 60_000;
    return {asOf, staleAt, expiresAt: staleAt + 180_000};
}
