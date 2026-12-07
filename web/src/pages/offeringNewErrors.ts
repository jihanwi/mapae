// When the offering form shows a field's error (W-T36, W-T81 follow-up). Pure, apart from the page
// so the rule is tested without rendering it.
import type {CreateForm} from "../lib/createOffering";

/** Fields whose change can raise another field's cross error (cliff vs length). */
export const RELATED: Partial<Record<keyof CreateForm | "allocation", readonly (keyof CreateForm)[]>> = {
    lockCliffValue: ["lockValue", "lockUnit", "lockCliffUnit"],
    vestingCliffDays: ["vestingDays"],
    minCommit: ["walletLimit"],
    walletLimit: ["raiseTarget"],
};

/** Whether a field's error is shown yet.
 *  - After "Next" (showAll), or once the field itself was edited: always.
 *  - When only a RELATED field was edited (W-T36: a filled wallet limit that falls out of range
 *    when the target changes must say so): only if the field has a value. An empty, untouched
 *    field keeps its hint instead: typing the raise target is exactly when the per-wallet limit's
 *    range hint is needed, and "enter a whole number" there would hide it. */
export function showError(i: {showAll: boolean; touchedSelf: boolean; touchedRelated: boolean; empty: boolean}): boolean {
    if (i.showAll || i.touchedSelf) return true;
    return i.touchedRelated && !i.empty;
}
