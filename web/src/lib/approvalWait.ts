// W-T83: "an approval is mined and we are waiting for the node to report the allowance". Between the
// approve transaction and the trade no transaction is in flight, so the tx phase is idle; this tiny
// store lets the button that started the action keep a pending label during that wait.
let waiting = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const approvalWaiting = () => waiting > 0;
export function subscribeApprovalWait(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
}
/** Runs `fn` with the waiting flag up; the flag always comes down, also when `fn` throws. */
export async function whileApprovalWait<T>(fn: () => Promise<T>): Promise<T> {
    waiting++;
    emit();
    try {
        return await fn();
    } finally {
        waiting--;
        emit();
    }
}
