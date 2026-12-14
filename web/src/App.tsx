import {GasFaucetLinks} from "./components/GasFaucetLinks";
import {Link, NavLink, Outlet, useLocation} from "react-router-dom";
import {useAccount, useDisconnect, useReadContract, useWriteContract} from "wagmi";
import {useWalletConnect} from "./hooks/useWalletConnect";
import {useSwitchToGiwa} from "./hooks/useSwitchToGiwa";
import {OpenInWalletApp, WalletPicker} from "./components/WalletPicker";
import {giwaSepolia} from "./config/chain";
import {useCopy} from "./copy";
import {LangToggle} from "./components/LangToggle";
import {ADDR_V3} from "./contracts/addressesV3";
import {ADDR_L1} from "./contracts/addressesV3L1";
import {MockDojangV3Abi, MockKRWV3Abi} from "./contracts/abisV3";
import {useOnboarding, useRedeemPeripherals} from "./hooks";
import {redeemTabVisible} from "./lib/redeemTab";
import {ToastRouteReset, useTx, useGlobalTxBusy} from "./components/tx";
import {fmt, shortAddr} from "./lib/format";
import {OnboardingProvider} from "./components/OnboardingModal";
import {TryGuideProvider} from "./components/TryGuide";
import {useTryGuide} from "./components/tryGuideContext";
import {showTryGuideEntry} from "./lib/tryGuide";
import {NicknameProvider, useNicknameModal} from "./components/NicknameModal";
import {useNickname} from "./hooks/comments";
import {ActivityProvider} from "./hooks/activity";
import {PokeWatcher} from "./hooks/poke";

/** Fixed-price offering section (every L1 MapaeFactory, W-T32 / W-T40): /offerings and the pages under it. */
export function isOfferingSection(pathname: string): boolean {
    return ["/offerings", "/offering/", "/membership", "/redeem", "/trade"].some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : `${p}/`));
}

/** Header entry to view or change my nickname. */
function NicknameButton() {
    const tr = useCopy();
    const {address} = useAccount();
    const nick = useNickname(address);
    const open = useNicknameModal();
    return (
        <button
            onClick={open}
            className="hidden sm:inline-flex items-center min-h-[44px] max-w-[160px] px-3 border border-ink-700 rounded-full text-[13px] text-hanji-100 hover:border-brass-600 truncate"
        >
            <span className="truncate">{nick.data ?? tr.social.nicknameButton}</span>
        </button>
    );
}

function Nav() {
    const tr = useCopy();
    const {address, isConnected, chainId} = useAccount();
    const {pathname} = useLocation();
    const legacy = isOfferingSection(pathname);
    const wc = useWalletConnect();
    const {disconnect} = useDisconnect();
    const {switchToGiwa} = useSwitchToGiwa();
    const {krwBalance, ethBalance, verified, ready} = useOnboarding(); // offering section (ADDR_L1) balances
    const openGuide = useTryGuide(); // null unless VITE_FEATURE_TRY_GUIDE=1
    // v3 screens show the v3 MockKRW balance (ADDR_V3); the two deployments are never mixed.
    const krwV3 = useReadContract({
        address: ADDR_V3.mockKRW,
        abi: MockKRWV3Abi,
        functionName: "balanceOf",
        args: [address ?? "0x0000000000000000000000000000000000000000"],
        chainId: giwaSepolia.id,
        query: {enabled: !!address && !legacy, refetchInterval: 15_000},
    });
    const {writeContractAsync} = useWriteContract();
    const {run, busy} = useTx();
    const globalBusy = useGlobalTxBusy();
    const wrongChain = isConnected && chainId !== giwaSepolia.id;

    // 상시 KRWs 재충전 (L1 결제 토큰 ADDR_L1.mockKRW) — 공모 섹션에서만 노출
    const faucetBtn = legacy && isConnected && !wrongChain ? (
        <button
            onClick={() => void run(tr.nav.faucetTxLabel, () =>
                writeContractAsync({address: ADDR_L1.mockKRW, abi: MockKRWV3Abi, functionName: "faucet", args: [tr.onboarding.faucetAmount], chainId: giwaSepolia.id}))}
            disabled={busy || globalBusy || ethBalance === 0n}
            aria-label={tr.nav.faucetTitle}
            title={ethBalance === 0n ? tr.onboarding.needGas : tr.nav.faucetTitle}
            className="flex-none whitespace-nowrap min-h-[44px] px-3.5 border border-ink-700 rounded-full text-[13px] text-hanji-100 hover:border-brass-600 active:border-brass-400 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-ink-700">
            <span className="hidden sm:inline">{tr.nav.faucet}</span>
            <span className="sm:hidden">{tr.nav.faucetShort}</span>
        </button>
    ) : null;

    // Top tabs (design-home): 토큰 / 발행 / 공모 / 피드 / (내 지갑, when connected). 공모 is active
    // across the whole offering section; 내 지갑 only on the connected wallet's own profile.
    const ownWallet = isConnected && address ? address : undefined;
    const tabs = [
        {to: "/", label: tr.nav.curves, active: pathname === "/" || pathname.startsWith("/t/")},
        {to: "/create", label: tr.nav.create, active: pathname.startsWith("/create")},
        {to: "/offerings", label: tr.nav.home, active: legacy},
        {to: "/feed", label: tr.nav.feed, active: pathname.startsWith("/feed")},
        ...(ownWallet ? [{to: `/w/${ownWallet}`, label: tr.nav.wallet, active: pathname.toLowerCase() === `/w/${ownWallet.toLowerCase()}`}] : []),
    ];
    // Offering-section sub tabs (routes unchanged)
    // decision 55: "리딤" only when some offering has redeem items or a sponsorship (shown on read
    // failure, hidden while loading); /redeem itself works either way
    const redeem = useRedeemPeripherals(legacy);
    const showRedeem = redeemTabVisible(redeem.status === "done" ? {status: "done", sponsors: redeem.sponsors, items: redeem.items, itemsError: redeem.itemsError} : {status: redeem.status}) || pathname.startsWith("/redeem");
    const subTabs = [
        {to: "/offerings", end: false, label: tr.nav.offeringList},
        {to: "/membership", end: false, label: tr.nav.membership},
        ...(showRedeem ? [{to: "/redeem", end: false, label: tr.nav.redeem}] : []),
        {to: "/trade", end: false, label: tr.nav.trade},
    ];
    const inlineCls = (active: boolean) =>
        `px-3.5 min-h-[44px] flex items-center text-[15px] whitespace-nowrap border-b-2 ${active ? "font-semibold text-hanji-100 border-brass-400" : "text-hanji-400 border-transparent hover:text-hanji-100"}`;
    const gridCls = (active: boolean) =>
        `flex items-center justify-center min-h-[44px] text-[14px] whitespace-nowrap border-b-2 ${active ? "font-semibold text-hanji-100 border-brass-400" : "text-hanji-400 border-transparent"}`;
    // W-T63: the UnderlineTabs look (links, not tab buttons: each one is a route)
    const subCls = ({isActive}: {isActive: boolean}) =>
        `flex-none flex items-center min-h-[44px] border-b-2 text-[14px] whitespace-nowrap ${isActive ? "border-brass-400 text-hanji-100 font-semibold" : "border-transparent text-hanji-400 font-medium hover:text-hanji-100"}`;
    const shownKrw = legacy ? krwBalance : ((krwV3.data as bigint | undefined) ?? 0n);

    const wallet = wrongChain ? (
        <button onClick={switchToGiwa}
            className="min-h-[44px] px-5 py-2.5 bg-brass-400 text-ink-950 rounded-input text-[14px] font-bold hover:bg-brass-500 active:bg-brass-600">
            {tr.wrongChain}
        </button>
    ) : isConnected && address ? (
        <button onClick={() => disconnect()} title={tr.nav.disconnect}
            className="flex items-center gap-2.5 min-h-[44px] px-4 py-2 border border-ink-700 rounded-full text-[13px] hover:border-brass-600 active:border-brass-400">
            <span className="w-[7px] h-[7px] rounded-full bg-success" />
            <span className="text-hanji-100 num">{shortAddr(address)}</span>
            <span className="hidden sm:flex items-center gap-2.5">
                <span className="text-ink-700">|</span>
                <span className="text-hanji-400"><span className="num">{fmt(shownKrw, 0, tr.locale)}</span> KRWs</span>
            </span>
        </button>
    ) : (
        <button onClick={wc.connectWallet} disabled={wc.isPending}
            className="min-h-[44px] px-5 py-2.5 bg-brass-400 text-ink-950 rounded-input text-[14px] font-bold hover:bg-brass-500 active:bg-brass-600 disabled:opacity-40">
            {tr.connect}
        </button>
    );

    // W-T78: the entry to the first-time guide, left of the wallet button, until onboarding is done.
    // Not connected: "?" below sm, the text from sm. Connected (wrong chain, or verification / KRWs
    // open): the text from lg only, because below that the faucet, the nickname and the wallet chip
    // already fill the row (estimated from the class widths: at 390px the row has 358px).
    const guideBtn = openGuide && showTryGuideEntry({connected: isConnected, ready, verified, krw: krwBalance}) ? (
        <button onClick={() => openGuide()} aria-label={tr.tryGuide.homeLink}
            className={`${isConnected ? "hidden lg:inline-flex" : "inline-flex"} flex-none items-center justify-center min-h-[44px] min-w-[32px] sm:px-1.5 text-[13px] text-hanji-400 hover:text-hanji-100 whitespace-nowrap`}>
            <span className="hidden sm:inline">{tr.tryGuide.navEntry}</span>
            <span aria-hidden="true" className="sm:hidden w-[26px] h-[26px] rounded-full border border-ink-700 grid place-items-center text-[14px]">?</span>
        </button>
    ) : null;

    return (
        <div className="border-b border-ink-700 sticky top-0 z-10" style={{background: "rgba(26,21,16,.94)", backdropFilter: "blur(8px)"}}>
            {/* 1줄: 로고 + (xl 이상 인라인 탭) + [faucet + 지갑] */}
            <div className="max-w-page mx-auto px-4 sm:px-8 min-h-[60px] sm:min-h-[64px] py-2 flex items-center gap-x-3 sm:gap-x-8">
                <NavLink to="/" className="flex items-center gap-2.5 flex-none">
                    <img src={`${import.meta.env.BASE_URL}logo.png`} alt={tr.nav.logoAlt} className="h-9 w-auto block" />
                    {/* wordmark hidden below sm so logo + KO/EN + faucet + wallet chip fit in 390px */}
                    <span className="hidden sm:inline font-serif text-[17px] font-bold text-hanji-100" style={{letterSpacing: "0.16em"}}>MAPAE</span>
                </NavLink>
                <nav className="hidden xl:flex gap-1 items-center flex-1 min-w-0">
                    {tabs.map((t) => (
                        <Link key={t.to} to={t.to} className={inlineCls(t.active)}>{t.label}</Link>
                    ))}
                </nav>
                <div className="flex-1 xl:flex-none" />
                <div className="flex items-center gap-2 flex-none">
                    <LangToggle />
                    {faucetBtn}
                    {/* v3 only, sm and up (at 390px the comments section has the same "change" link) */}
                    {!legacy && isConnected && !wrongChain && <NicknameButton />}
                    {guideBtn}
                    {wallet}
                </div>
            </div>
            {/* 2줄(xl 미만): 상단 탭 등분 풀폭 */}
            <nav className={`grid ${tabs.length === 5 ? "grid-cols-5" : tabs.length === 4 ? "grid-cols-4" : "grid-cols-3"} xl:hidden border-t border-ink-700`}>
                {tabs.map((t) => (
                    <Link key={t.to} to={t.to} className={gridCls(t.active)}>{t.label}</Link>
                ))}
            </nav>
            {wc.choices && <WalletPicker choices={wc.choices} onChoose={wc.choose} onClose={wc.closePicker} />}
            {wc.openInApp && <OpenInWalletApp onClose={wc.closeOpenInApp} />}
            {/* 공모 섹션 하위 탭 */}
            {legacy && (
                <nav className="border-t border-ink-700">
                    <div className="max-w-page mx-auto px-4 sm:px-8 flex gap-[26px] overflow-x-auto no-scrollbar">
                        {subTabs.map((t) => (
                            <NavLink key={t.to} to={t.to} end={t.end} className={subCls}>{t.label}</NavLink>
                        ))}
                    </div>
                </nav>
            )}
        </div>
    );
}

function OnboardingStep({done, n, label, txLabel, tx, blocked}: {
    done: boolean; n: string; label: string; txLabel: string; tx: () => Promise<`0x${string}`>; blocked?: boolean;
}) {
    const tr = useCopy();
    const {run, busy, phase} = useTx();
    const globalBusy = useGlobalTxBusy();
    const text = phase === "wallet" ? tr.tx.pendingWallet : phase === "confirming" ? tr.tx.pendingTx : label;
    return (
        <button onClick={() => void run(txLabel, tx)} disabled={done || busy || globalBusy || blocked}
            className={`flex items-center gap-2 min-h-[44px] py-1.5 ${done ? "text-success cursor-default" : "text-brass-400 hover:text-brass-500 active:text-brass-600 disabled:opacity-60"}`}>
            <span className="w-[18px] h-[18px] rounded-full border grid place-items-center text-[11px] flex-none"
                style={{borderColor: "currentColor"}}>{done ? "✓" : n}</span>
            {done ? tr.onboarding.done(label) : text}
        </button>
    );
}

function OnboardingStrip() {
    const tr = useCopy();
    const {isConnected, chainId} = useAccount();
    const {krwBalance, verified, ethBalance, isError} = useOnboarding();
    const {writeContractAsync} = useWriteContract();
    // #8: 읽기 실패 시엔 스트립 자체를 숨긴다 (완료한 사용자에게 재등장 방지)
    if (!isConnected || chainId !== giwaSepolia.id || isError || (krwBalance > 0n && verified)) return null;
    const noGas = ethBalance === 0n; // #3-a: 가스 없으면 온보딩부터 막힘
    return (
        <div className="bg-ink-900 border-b border-ink-700">
            <div className="max-w-page mx-auto px-4 sm:px-8 py-1.5 sm:py-3">
                {noGas && (
                    <div className="rounded-input px-4 py-2.5 mb-2 text-[13px] text-brass-400"
                        style={{background: "rgba(195,154,59,.08)", border: "1px solid rgba(195,154,59,.3)"}}>
                        {tr.onboarding.needGas}{" "}
                        <GasFaucetLinks />
                    </div>
                )}
                <div className="flex items-center gap-x-5 gap-y-1 flex-wrap text-[13px]">
                    <span className="text-hanji-400 font-semibold">{tr.onboarding.title}</span>
                    <OnboardingStep done={krwBalance > 0n} blocked={noGas} n="1" label={tr.onboarding.faucet} txLabel={tr.onboarding.faucetTxLabel}
                        tx={() => writeContractAsync({address: ADDR_L1.mockKRW, abi: MockKRWV3Abi, functionName: "faucet", args: [tr.onboarding.faucetAmount], chainId: giwaSepolia.id})} />
                    <span className="text-ink-700 hidden sm:inline">→</span>
                    <OnboardingStep done={verified} blocked={noGas} n="2" label={tr.onboarding.verify} txLabel={tr.onboarding.verifyTxLabel}
                        tx={() => writeContractAsync({address: ADDR_L1.mockDojang, abi: MockDojangV3Abi, functionName: "selfVerify", chainId: giwaSepolia.id})} />
                </div>
            </div>
        </div>
    );
}

export default function App() {
    const tr = useCopy();
    const {pathname} = useLocation();
    return (
        <div className="min-h-[100dvh] bg-ink-950 text-hanji-100">
            <NicknameProvider>
                {/* W-T78: around Nav too, so the header and useWalletConnect can open the guide */}
                <TryGuideProvider>
                <ToastRouteReset pathname={pathname} />
                <Nav />
                {/* offering section: ADDR_L1-based onboarding strip (W-T41: both languages) */}
                {isOfferingSection(pathname) && <OnboardingStrip />}
                <OnboardingProvider>
                    <ActivityProvider enabled={!isOfferingSection(pathname)}>
                        {/* asks the indexer to catch up when this tab's trades run ahead of it (v3 only) */}
                        {!isOfferingSection(pathname) && <PokeWatcher />}
                        <Outlet />
                    </ActivityProvider>
                </OnboardingProvider>
                {/* W-T84: testnet notice on every app route (the waitlist shell is a separate tree) */}
                <footer className="border-t border-ink-700 px-4 py-6 text-center text-[12px] text-hanji-400">{tr.footer.testnet}</footer>
                </TryGuideProvider>
            </NicknameProvider>
        </div>
    );
}
