import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchKrMinuteCandles, fetchUsMinuteTurnover } = vi.hoisted(() => ({ fetchKrMinuteCandles: vi.fn(), fetchUsMinuteTurnover: vi.fn() }));
vi.mock("@/lib/kr-minute-candle-cache", () => ({ fetchKrMinuteCandles }));
vi.mock("@/lib/kis-us-minute-turnover", () => ({ fetchUsMinuteTurnover }));

import { fetchPaperIntradayObservations } from "./paper-trading-intraday-source";

describe("paper trading KIS minute source", () => {
  beforeEach(() => { fetchKrMinuteCandles.mockReset(); fetchUsMinuteTurnover.mockReset(); });

  it("converts KR exchange candle time and disables the legacy raw request log", async () => {
    fetchKrMinuteCandles.mockResolvedValue([{ date: "20261204", time: "093000", close: 101, volume: 22 }]);
    const rows = await fetchPaperIntradayObservations({ market: "KR", code: "005930", exchange: "KOSPI" });
    expect(fetchKrMinuteCandles).toHaveBeenCalledWith("005930", 120, "KOSPI", { persistFetchLog: false });
    expect(rows).toEqual([{ date: "20261204", localTime: "0930", price: 101, volume: 22, sourceAt: "2026-12-04T00:30:00.000Z", updatedAt: null }]);
  });

  it("converts US timestamps into exchange-local time and bounds pagination", async () => {
    fetchUsMinuteTurnover.mockResolvedValue({ ok: true, points: [{ observedAt: Date.parse("2026-12-03T15:30:00.000Z"), price: 350, volume: 17 }] });
    const rows = await fetchPaperIntradayObservations({ market: "US", code: "AAPL", exchange: "NAS" });
    expect(fetchUsMinuteTurnover).toHaveBeenCalledWith({ code: "AAPL", market: "NAS", maxPages: 2, logDiagnostics: false });
    expect(rows).toEqual([{ date: "20261203", localTime: "1030", price: 350, volume: 17, sourceAt: "2026-12-03T15:30:00.000Z", updatedAt: null }]);
  });
});
