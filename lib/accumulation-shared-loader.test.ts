import { expect, it, vi } from "vitest";
vi.mock("./accumulation-repository", () => ({
  loadAccumulationInstruments: vi.fn(),
  getAccumulationSourceLoadTimings: vi.fn(),
}));
import { loadAccumulationInstruments } from "./accumulation-repository";
import { runAccumulationScreener } from "./accumulation-screener";
import { GET as touch } from "../app/api/scan/kr-ema9-touch-rvol/route";
import { GET as above } from "../app/api/scan/kr-ema9-rvol/route";
import { GET as bands } from "../app/api/scan/kr-bollinger-rebound-ema9-rvol-avg/route";

it("shares one database load across three KR scans and the accumulation screener", async () => {
  let finish!: (rows: []) => void;
  vi.mocked(loadAccumulationInstruments).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const requests = [touch(), above(), bands(), runAccumulationScreener("KR")];
  expect(loadAccumulationInstruments).toHaveBeenCalledTimes(1);
  finish([]);
  const [a, b, c, report] = await Promise.all(requests);
  expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
  expect(report.ok).toBe(true);
});
