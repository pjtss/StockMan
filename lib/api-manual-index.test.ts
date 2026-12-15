import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/public/api-manual/route";
import { categoryFor, indexVersion, searchOperations } from "@/lib/api-manual-index";

const call = (query: string) => GET(new NextRequest("https://example.test/api/public/api-manual?" + query));

describe("API manual index", () => {
  it("ranks domain terms and exact paths", async () => {
    const result = await call("q=" + encodeURIComponent("일봉")).json();
    expect(result.items[0].path).toBe("/api/public/daily-candles");
    const exact = await call("q=" + encodeURIComponent("/api/stock/lookup")).json();
    expect(exact.items[0].path).toBe("/api/stock/lookup");
    expect(categoryFor("/api/public/api-manual")).toBe("system");
    expect(searchOperations([], "anything")).toEqual([]);
  });
  it("binds pagination to query and index version", async () => {
    const first = await call("limit=2").json();
    expect(first.indexVersion).toMatch(/^[a-f0-9]{64}$/);
    const second = await call("limit=2&cursor=" + encodeURIComponent(first.nextCursor)).json();
    expect(second.items[0].id).not.toBe(first.items[0].id);
    expect(call("q=other&cursor=" + encodeURIComponent(first.nextCursor)).status).toBe(400);
    const cursor = Buffer.from(JSON.stringify({ offset: 2, scope: JSON.stringify(["", null, null]), version: "old" })).toString("base64url");
    expect(call("cursor=" + cursor).status).toBe(409);
    expect(indexVersion({ a: 1 })).not.toBe(indexVersion({ a: 2 }));
  });
  it("rejects invalid filters and exposes document links", async () => {
    expect(call("limit=0").status).toBe(400);
    expect(call("category=unknown").status).toBe(400);
    expect(call("cursor=invalid").status).toBe(400);
    const data = await call("q=" + encodeURIComponent("/api/public/market-impact-events")).json();
    expect(data.items[0].relatedDocuments.length).toBeGreaterThan(0);
  });
});
