import { describe, expect, it, vi } from "vitest";

const { recommend } = vi.hoisted(() => ({ recommend: vi.fn() }));
vi.mock("@/lib/multi-timeframe-recommendations", () => ({ recommendMultiTimeframe: recommend }));

import { GET } from "@/app/api/scan/multi-timeframe-recommendations/route";

describe("multi-timeframe recommendations route", () => {
  it("serves recommendations without authentication", async () => {
    recommend.mockResolvedValueOnce({ ok: true, items: [] });
    const response = await GET(new Request("https://example.test/api/scan/multi-timeframe-recommendations?market=KR&mode=swing&limit=50"));
    expect(response.status).toBe(200);
    expect(recommend).toHaveBeenCalledWith("KR", "swing", 50);
  });
});
