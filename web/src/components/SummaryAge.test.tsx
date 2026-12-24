import {renderToStaticMarkup} from "react-dom/server";
import {afterEach, expect, it, vi} from "vitest";
import {SummaryAge} from "./SummaryAge";

vi.mock("../copy", () => ({useCopy: () => ({locale: "ko-KR"})}));
afterEach(() => { vi.useRealTimers(); });
it("shows the snapshot time, a delay warning, and then an unavailable message", () => {
    vi.useFakeTimers();
    const data = {indexedBlock: "12", indexedTs: "1", curves: {}, asOf: 1000, staleAt: 901000, expiresAt: 1081000};
    const html = () => renderToStaticMarkup(<SummaryAge data={data} failed={false} />);
    vi.setSystemTime(5000);
    expect(html()).toContain("기준");
    expect(html()).not.toContain("갱신 지연");
    vi.setSystemTime(data.staleAt);
    expect(html()).toContain("갱신 지연");
    vi.setSystemTime(data.expiresAt);
    expect(html()).toContain("불러올 수 없습니다");
    expect(html()).not.toContain("기준");
});
