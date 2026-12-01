import { describe, expect, it, vi } from "vitest";

const { scan } = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock("@/lib/multi-timeframe-bb-pullback", () => ({ scanMultiTimeframeBbPullback: scan }));

import { GET } from "@/app/api/scan/multi-timeframe-bb-pullback/route";

describe("multi-timeframe Bollinger pullback route", () => {
  it("serves market scans without authentication", async () => {
    scan.mockResolvedValueOnce({ ok: true, items: [] });
    const response = await GET(new Request("https://example.test/api/scan/multi-timeframe-bb-pullback?market=KR"));
    expect(response.status).toBe(200);
    expect(scan).toHaveBeenCalledWith("KR", "pullback");
  });
});
