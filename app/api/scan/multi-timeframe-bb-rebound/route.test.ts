import { describe, expect, it, vi } from "vitest";

const { scan } = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock("@/lib/multi-timeframe-bb-rebound", () => ({ scanMultiTimeframeBbRebound: scan }));

import { GET } from "@/app/api/scan/multi-timeframe-bb-rebound/route";

describe("multi-timeframe Bollinger rebound route", () => {
  it("serves bounded market scans without authentication", async () => {
    scan.mockResolvedValueOnce({ ok: true, items: [] });
    const response = await GET(new Request("https://example.test/api/scan/multi-timeframe-bb-rebound?market=US&limit=500"));
    expect(response.status).toBe(200);
    expect(scan).toHaveBeenCalledWith("US", 100);
  });
});
