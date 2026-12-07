// First-time guide (W-T78), behind VITE_FEATURE_TRY_GUIDE. Four steps from "no wallet" to "ready to
// trade or commit"; each step reads its own state and shows a check when it is finished.
// Layout follows OnboardingModal: w-full with a max width and an mx-4 gutter at 390px, scrolls
// inside (max-h + overflow-y-auto), closes on a backdrop click.
import {ReactNode, useCallback, useEffect, useRef, useState} from "react";
import {useAccount, useConnectors, useWriteContract} from "wagmi";
import {useCopy} from "../copy";
import {giwaSepolia} from "../config/chain";
import {ADDR_L1} from "../contracts/addressesV3L1";
import {MockDojangV3Abi, MockKRWV3Abi} from "../contracts/abisV3";
import {useOnboarding} from "../hooks";
import {useSwitchToGiwa} from "../hooks/useSwitchToGiwa";
import {useWalletConnect} from "../hooks/useWalletConnect";
import {FLAGS} from "../lib/flags";
import {tryGuideSteps, walletDetected} from "../lib/tryGuide";
import {Step} from "./OnboardingModal";
import {OpenTryGuide, TryGuideCtx} from "./tryGuideContext";
import {useGlobalTxBusy, useTx} from "./tx";
import {PrimaryBtn, SecondaryBtn} from "./ui";
import {OpenInWalletApp, WalletPicker} from "./WalletPicker";

/** Provides useTryGuide() and renders the modal. With the flag off it provides nothing. */
export function TryGuideProvider({children}: {children: ReactNode}) {
    const [open, setOpen] = useState(false);
    // Set when "Connect wallet" opened the guide because the browser has no wallet (W-T80).
    const [noWalletHint, setNoWalletHint] = useState(false);
    const show = useCallback<OpenTryGuide>((o) => {
        setOpen(true);
        setNoWalletHint(o?.reason === "noWallet");
    }, []);
    const close = useCallback(() => {
        setOpen(false);
        setNoWalletHint(false);
    }, []);
    if (!FLAGS.tryGuide) return <>{children}</>;
    return (
        <TryGuideCtx.Provider value={show}>
            {children}
            {open && <TryGuideModal noWalletHint={noWalletHint} onClose={close} />}
        </TryGuideCtx.Provider>
    );
}

function TryGuideModal({noWalletHint, onClose}: {noWalletHint: boolean; onClose: () => void}) {
    const tr = useCopy();
    const t = tr.tryGuide;
    const {isConnected, chainId} = useAccount();
    const connectors = useConnectors();
    // Step 2's own "no wallet" handling (W-T80): the hook's default would call the guide's opener,
    // which does nothing on a guide that is already open. Instead show the notice and bring step 1
    // into view. `nudge` re-runs the scroll on every such click, after the notice has rendered.
    const [hint, setHint] = useState(false);
    const [nudge, setNudge] = useState(0);
    const step1Ref = useRef<HTMLDivElement>(null);
    const wc = useWalletConnect({
        onNoWallet: () => {
            setHint(true);
            setNudge((n) => n + 1);
        },
    });
    useEffect(() => {
        if (nudge > 0) step1Ref.current?.scrollIntoView({block: "nearest"});
    }, [nudge]);
    const {switchToGiwa, isPending: switching} = useSwitchToGiwa();
    // The offering section's reads: ADDR_L1.mockKRW balance and ADDR_L1.dojangAnyOf verification.
    const {krwBalance, verified, ethBalance} = useOnboarding();
    const {writeContractAsync} = useWriteContract();
    const {run, busy} = useTx();
    const globalBusy = useGlobalTxBusy();

    const hasEthereum = typeof window !== "undefined" && !!(window as {ethereum?: unknown}).ethereum;
    const s = tryGuideSteps({
        walletDetected: walletDetected(connectors.map((c) => c.id), hasEthereum),
        connected: isConnected,
        rightChain: chainId === giwaSepolia.id,
        eth: ethBalance,
        verified,
        krw: krwBalance,
    });
    const showHint = (hint || noWalletHint) && !s.wallet;
    const blocked = !s.network || busy || globalBusy || ethBalance === 0n;
    const doneLine = (label: string) => <p className="m-0 min-h-[32px] flex items-center text-[13px] text-success">✓ {tr.onboarding.done(label)}</p>;

    return (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink-950/80" role="dialog" aria-modal="true" aria-label={t.title} onClick={onClose}>
            <div
                className="w-full max-w-[440px] mx-4 max-h-[90dvh] overflow-y-auto bg-ink-800 border border-ink-700 rounded-card p-5 sm:p-7"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 mb-3">
                    <h2 className="m-0 text-[19px] font-bold">{t.title}</h2>
                    <button onClick={onClose} aria-label={t.close} className="text-hanji-400 hover:text-hanji-100 text-[18px] leading-none min-h-[32px] px-1">
                        ✕
                    </button>
                </div>

                <div ref={step1Ref}>
                    {showHint && (
                        <div role="status" className="rounded-input px-4 py-3.5 mb-4 text-[14px] text-brass-400 border border-brass-600 bg-ink-900">
                            {t.noWalletNotice}
                        </div>
                    )}
                    <Step n={1} title={t.walletTitle} done={s.wallet}>
                        <p className="m-0 mb-2 text-[13px] text-hanji-400">{t.walletNote}</p>
                        {showHint && <p className="m-0 mb-2 text-[13px] text-hanji-400">{t.walletReload}</p>}
                        <a href={t.walletInstallUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[32px] text-[13px] text-brass-400 hover:text-hanji-100">
                            {t.walletInstall}
                        </a>
                    </Step>
                </div>

                <Step n={2} title={t.networkTitle} done={s.network}>
                    <p className="m-0 mb-3 text-[13px] text-hanji-400">{t.networkNote}</p>
                    {/* Not disabled when no wallet is detected: an extension that injects late must
                        still connect, so the hook decides and calls onNoWallet when there is none. */}
                    {!isConnected ? (
                        <PrimaryBtn className="w-full" disabled={wc.isPending} onClick={wc.connectWallet}>
                            {tr.connect}
                        </PrimaryBtn>
                    ) : (
                        <PrimaryBtn className="w-full" disabled={switching} onClick={switchToGiwa}>
                            {tr.wrongChain}
                        </PrimaryBtn>
                    )}
                </Step>

                <Step n={3} title={t.gasTitle} done={s.gas}>
                    <p className="m-0 mb-2 text-[13px] text-hanji-400">{t.gasNote}</p>
                    <a href={tr.onboarding.gasFaucetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[32px] text-[13px] text-brass-400 hover:text-hanji-100">
                        {tr.onboarding.gasFaucet}
                    </a>
                </Step>

                <Step n={4} title={t.onboardTitle} done={s.onboard}>
                    <p className="m-0 mb-3 text-[13px] text-hanji-400">{t.onboardNote}</p>
                    <div className="grid gap-2">
                        {s.verified ? doneLine(tr.onboarding.verifyTxLabel) : (
                            <SecondaryBtn
                                className="w-full"
                                disabled={blocked}
                                onClick={() => void run(tr.onboarding.verifyTxLabel, () =>
                                    writeContractAsync({address: ADDR_L1.mockDojang, abi: MockDojangV3Abi, functionName: "selfVerify", chainId: giwaSepolia.id}))}
                            >
                                {tr.onboarding.verifyTxLabel}
                            </SecondaryBtn>
                        )}
                        {/* ADDR_V3.mockKRW and ADDR_L1.mockKRW are the same address today. The L1 one
                            is used on purpose: the balance above is read from ADDR_L1, so the button
                            and the check stay on one token if the two ever differ. */}
                        {s.krw ? doneLine(tr.onboarding.faucetTxLabel) : (
                            <SecondaryBtn
                                className="w-full"
                                disabled={blocked}
                                onClick={() => void run(tr.onboarding.faucetTxLabel, () =>
                                    writeContractAsync({address: ADDR_L1.mockKRW, abi: MockKRWV3Abi, functionName: "faucet", args: [tr.onboarding.faucetAmount], chainId: giwaSepolia.id}))}
                            >
                                {tr.onboarding.faucetTxLabel}
                            </SecondaryBtn>
                        )}
                    </div>
                </Step>

                <p className="m-0 border-t border-ink-700 pt-4 text-[12px] text-hanji-400">{t.footer}</p>

                {wc.choices && <WalletPicker choices={wc.choices} onChoose={wc.choose} onClose={wc.closePicker} />}
                {wc.openInApp && <OpenInWalletApp onClose={wc.closeOpenInApp} />}
            </div>
        </div>
    );
}
