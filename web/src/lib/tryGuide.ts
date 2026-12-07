// Which steps of the first-time guide (TryGuide, W-T78) are finished, from wallet and chain state.

export type TryGuideInput = {
    /** A browser wallet is present (an injected connector or window.ethereum). */
    walletDetected: boolean;
    connected: boolean;
    /** Connected to GIWA Sepolia. */
    rightChain: boolean;
    /** Native balance; undefined while loading or when not connected. */
    eth: bigint | undefined;
    verified: boolean;
    /** Test KRWs balance; undefined while loading or when not connected. */
    krw: bigint | undefined;
};

export type TryGuideSteps = {wallet: boolean; network: boolean; gas: boolean; verified: boolean; krw: boolean; onboard: boolean};

/** wagmi's generic injected connector: always configured, only real when window.ethereum exists. */
const GENERIC_INJECTED_ID = "injected";

/** A browser wallet is present: one announced itself (EIP-6963), or window.ethereum backs the generic connector. */
export function walletDetected(connectorIds: readonly string[], hasEthereum: boolean): boolean {
    return connectorIds.some((id) => id !== GENERIC_INJECTED_ID) || (hasEthereum && connectorIds.includes(GENERIC_INJECTED_ID));
}

/** Balances and verification count only on the right chain: they are read from GIWA Sepolia. */
export function tryGuideSteps(i: TryGuideInput): TryGuideSteps {
    const network = i.connected && i.rightChain;
    const verified = network && i.verified;
    const krw = network && (i.krw ?? 0n) > 0n;
    return {
        // a connected wallet exists even when it came through WalletConnect and nothing is injected
        wallet: i.walletDetected || i.connected,
        network,
        gas: network && (i.eth ?? 0n) > 0n,
        verified,
        krw,
        onboard: verified && krw,
    };
}

/** The header entry shows until the wallet is connected and onboarding (verification + KRWs) is done.
 *  `ready` is false while the reads are loading: a returning user must not see the entry flash. */
export function showTryGuideEntry(i: Pick<TryGuideInput, "connected" | "verified" | "krw"> & {ready: boolean}): boolean {
    if (!i.connected) return true;
    if (!i.ready) return false;
    return !(i.verified && (i.krw ?? 0n) > 0n);
}
