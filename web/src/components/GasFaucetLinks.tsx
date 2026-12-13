import {useCopy} from "../copy";

/** W-T83: gas faucet links. Primary: the Nodit faucet (the note tells users no account is needed, only
 *  a wallet address, once every 24 hours); secondary: the GIWA docs page that lists the other faucets. `label` overrides the primary text. */
export function GasFaucetLinks({label, primaryClassName}: {label?: string; primaryClassName?: string}) {
    const t = useCopy().onboarding;
    return (
        <>
            <a href={t.gasFaucetUrl} target="_blank" rel="noopener noreferrer" className={primaryClassName}>{label ?? t.gasFaucet}</a>
            <span className="text-hanji-400"> · </span>
            <a href={t.gasFaucetMoreUrl} target="_blank" rel="noopener noreferrer" className="text-hanji-400 hover:text-hanji-100">{t.gasFaucetMore}</a>
            <span className="block mt-1 text-[12px] text-hanji-400">{t.gasFaucetNote}</span>
        </>
    );
}
