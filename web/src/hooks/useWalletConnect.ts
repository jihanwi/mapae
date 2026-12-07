// Single wallet-connect flow shared by the nav button and the onboarding modal.
// - EIP-6963 discovery (wagmi multiInjectedProviderDiscovery): 1 wallet → connect directly,
//   2+ wallets → let the user pick (name + icon).
// - No discovered wallet but window.ethereum present → generic injected connector.
// - Neither → "noWallet" (order in lib/noWallet.ts): on a mobile browser the "open in a wallet app"
//   modal (W-T17); on desktop the caller's onNoWallet if given, else the first-time guide with its
//   "no wallet found" notice when it is available (W-T78, W-T80), else a toast.
//   Connect failures are classified (rejected / pending / unknown).
// - No chainId is passed to connect: the wallet connects on whatever chain it is on, and a wrong
//   chain is handled afterwards by useSwitchToGiwa (nav button / onboarding step 1).
import {useCallback, useEffect, useRef, useState} from "react";
import {Connector, useConnect, useConnectors} from "wagmi";
import {useCopy} from "../copy";
import {useToast} from "../components/tx";
import {useTryGuide} from "../components/tryGuideContext";
import {classifyConnectError} from "../lib/connectError";
import {noWalletAction} from "../lib/noWallet";
import {isMobileBrowser} from "../lib/share";

const onMobile = () => typeof navigator !== "undefined" && isMobileBrowser(navigator.userAgent, navigator.maxTouchPoints ?? 0);

const GENERIC_INJECTED_ID = "injected";

export function useWalletConnect(opts?: {onSuccess?: () => void; onNoWallet?: () => void}) {
    // Read through a ref: callers pass an inline object, which must not rebuild the callbacks below
    // on every render.
    const optsRef = useRef(opts);
    useEffect(() => {
        optsRef.current = opts;
    });
    const tr = useCopy();
    const push = useToast();
    const connectors = useConnectors();
    const {connect, isPending} = useConnect();
    const [choices, setChoices] = useState<readonly Connector[] | null>(null);
    const [openInApp, setOpenInApp] = useState(false);
    const openGuide = useTryGuide(); // null when the flag is off or outside the app shell (waitlist)
    const noWallet = useCallback(() => {
        const action = noWalletAction({mobile: onMobile(), hasOverride: !!optsRef.current?.onNoWallet, hasGuide: !!openGuide});
        if (action === "openInApp") setOpenInApp(true);
        else if (action === "override") optsRef.current?.onNoWallet?.();
        else if (action === "guide") openGuide?.({reason: "noWallet"});
        else push({kind: "error", text: tr.errors.noWallet});
    }, [push, tr, openGuide]);

    const fail = useCallback(
        (err: unknown) => {
            const kind = classifyConnectError(err);
            if (kind === "noWallet") return noWallet();
            const text = kind === "rejected" ? tr.wallet.rejected : kind === "pending" ? tr.wallet.pending : tr.wallet.unknown;
            push({kind: "error", text});
        },
        [push, tr, noWallet]
    );

    const connectWith = useCallback(
        (c: Connector) => {
            setChoices(null);
            connect({connector: c}, {onSuccess: () => optsRef.current?.onSuccess?.(), onError: fail});
        },
        [connect, fail]
    );

    const connectWallet = useCallback(() => {
        const discovered = connectors.filter((c) => c.id !== GENERIC_INJECTED_ID);
        if (discovered.length === 1) return connectWith(discovered[0]);
        if (discovered.length > 1) return setChoices(discovered);
        const generic = connectors.find((c) => c.id === GENERIC_INJECTED_ID);
        const hasEthereum = typeof window !== "undefined" && !!(window as {ethereum?: unknown}).ethereum;
        if (generic && hasEthereum) return connectWith(generic);
        noWallet();
    }, [connectors, connectWith, noWallet]);

    return {connectWallet, isPending, choices, choose: connectWith, closePicker: () => setChoices(null), openInApp, closeOpenInApp: () => setOpenInApp(false)};
}
