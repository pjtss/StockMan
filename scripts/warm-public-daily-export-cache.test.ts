import { afterEach, describe, expect, it, vi } from "vitest";
import { warmPublicDailyExportCache, warmPublicDailyExportCaches } from "./warm-public-daily-export-cache.mjs";

describe("warmPublicDailyExportCache", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drains a successful default compact-v2 gzip MISS so the process can retain the completed snapshot", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "MISS" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache("US", "http://127.0.0.1:3000/")).resolves.toEqual({ market: "US", format: "compact-v2", cacheStatus: "MISS", gzipBytes: 3 });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3000/api/public/daily-export/us?format=compact-v2", { signal: expect.any(AbortSignal) });
  });

  it("warms the requested full response format", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "MISS" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache("KR", "http://127.0.0.1:3000", "full")).resolves.toEqual({ market: "KR", format: "full", cacheStatus: "MISS", gzipBytes: 2 });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3000/api/public/daily-export/kr?format=full", { signal: expect.any(AbortSignal) });
  });

  it("warms the schema-light compact-v2 response format", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "MISS" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache("US", "http://127.0.0.1:3000", "compact-v2"))
      .resolves.toMatchObject({ market: "US", format: "compact-v2", cacheStatus: "MISS", gzipBytes: 2 });
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3000/api/public/daily-export/us?format=compact-v2", { signal: expect.any(AbortSignal) });
  });

  it("accepts an existing HIT and normalizes the market", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([9]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "HIT" },
    })));
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache(" Kr ")).resolves.toMatchObject({ market: "KR", format: "compact-v2", cacheStatus: "HIT", gzipBytes: 1 });
  });

  it("accepts STALE responses while the process schedules its background refresh", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2]), {
      status: 200,
      headers: { "content-type": "application/gzip", "x-public-daily-export-cache": "STALE" },
    })));
    vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCache("US", "http://127.0.0.1:3000", "full"))
      .resolves.toMatchObject({ market: "US", format: "full", cacheStatus: "STALE", gzipBytes: 2 });
  });

  it("warms all market and format snapshots serially and continues after one failure", async () => {
    const statuses = ["HIT", "MISS", "STALE", "HIT", "HIT", "HIT", "HIT", "HIT", "HIT", "HIT"];
    const fetchMock = vi.fn(async () => {
      const status = statuses.shift();
      if (status === "MISS") return new Response("unavailable", { status: 503 });
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "application/gzip", "x-public-daily-export-cache": status },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(warmPublicDailyExportCaches()).rejects.toThrow("1 public daily export cache warm target(s) failed");
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://127.0.0.1:3000/api/public/daily-export/kr?format=compact-v2",
      "http://127.0.0.1:3000/api/public/daily-export/kr?format=compact-v3",
      "http://127.0.0.1:3000/api/public/daily-export/kr?format=compact-v4",
      "http://127.0.0.1:3000/api/public/daily-export/kr?format=compact",
      "http://127.0.0.1:3000/api/public/daily-export/kr?format=full",
      "http://127.0.0.1:3000/api/public/daily-export/us?format=compact-v2",
      "http://127.0.0.1:3000/api/public/daily-export/us?format=compact-v3",
      "http://127.0.0.1:3000/api/public/daily-export/us?format=compact-v4",
      "http://127.0.0.1:3000/api/public/daily-export/us?format=compact",
      "http://127.0.0.1:3000/api/public/daily-export/us?format=full",
    ]);
  });

  it("rejects invalid markets before issuing a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(warmPublicDailyExportCache("NASDAQ")).rejects.toThrow("market must be kr or us");
    expect(fetchMock).not.toHaveBeenCalled();

    await expect(warmPublicDailyExportCache("US", "http://127.0.0.1:3000", "gzip")).rejects.toThrow("format must be compact, compact-v2, compact-v3, compact-v4, or full");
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
