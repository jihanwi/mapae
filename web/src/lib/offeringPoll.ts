// Share recent reads across mounts. A missing index or outage already has a live
// RPC fallback. Keep probing for recovery at a lower rate while visible.
export const offeringPoll = {
    staleTime: 10_000,
    refetchIntervalInBackground: false,
    refetchInterval: ({state}: {state: {data: unknown; status: string}}) =>
        state.status === "error" || state.data === null ? 60_000 : 15_000,
    retry: 0,
};
