import { afterEach, describe, expect, it, vi } from "vitest";
import { warmPublicDailyExportCache } from "./warm-public-daily-export-cache.mjs";

describe("warmPublicDailyExportCache", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drains a successful gzip MISS so the process can retain the completed snapshot", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "MISS" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache("US", "http://127.0.0.1:3000/")).resolves.toEqual({ market: "US", cacheStatus: "MISS", gzipBytes: 3 });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3000/api/public/daily-export/us", { signal: expect.any(AbortSignal) });
  });

  it("accepts an existing HIT and normalizes the market", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([9]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "HIT" },
    })));
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache(" Kr ")).resolves.toMatchObject({ market: "KR", cacheStatus: "HIT", gzipBytes: 1 });
  });

  it("rejects invalid markets before issuing a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(warmPublicDailyExportCache("NASDAQ")).rejects.toThrow("market must be kr or us");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects HTTP failures and non-gzip responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));
    await expect(warmPublicDailyExportCache("US")).rejects.toThrow("HTTP 503");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("not gzip", { status: 200, headers: { "content-type": "text/plain" } })));
    await expect(warmPublicDailyExportCache("US")).rejects.toThrow("did not return application/gzip");
  });

  it("rejects empty bodies", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "MISS" },
    })));
    await expect(warmPublicDailyExportCache("US")).rejects.toThrow("empty body");
  });
});
