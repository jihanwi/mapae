import {useCopy} from "../copy";
import type {ServerSummary} from "../lib/chainMerge";
import {summaryAge} from "../lib/summaryAge";
import {useNow} from "./feed";

export function SummaryAge({data, failed}: {data?: ServerSummary; failed: boolean}) {
    const {locale} = useCopy();
    const now = useNow();
    const age = summaryAge(data, now * 1000);
    const ko = locale.startsWith("ko");
    if (failed || age === "expired") {
        return <p role="status" className="text-error text-[12px]">{ko ? "공개 거래 통계를 불러올 수 없습니다." : "Public trading stats unavailable."}</p>;
    }
    if (age === "live" || !data?.asOf) return null;
    const asOf = new Date(data.asOf).toLocaleTimeString(locale, {hour: "2-digit", minute: "2-digit"});
    const delayed = age === "stale";
    return <p role="status" className={delayed ? "text-error text-[12px]" : "text-hanji-400 text-[12px]"}>
        {ko ? `거래 통계 · ${asOf} 기준${delayed ? " · 갱신 지연" : ""}` : `Trading stats as of ${asOf}${delayed ? " · Update delayed" : ""}`}
    </p>;
}
