import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_CACHED_RESPONSE_BYTES = 16 * 1024 * 1024;
const MARKET_CODES = new Set(["kr", "us"]);
const FORMATS = new Set(["compact", "compact-v2", "compact-v3", "compact-v4", "full"]);
const WARM_TARGETS = [
  ["kr", "compact-v2"],
  ["kr", "compact-v3"],
  ["kr", "compact-v4"],
  ["kr", "compact"],
  ["kr", "full"],
  ["us", "compact-v2"],
  ["us", "compact-v3"],
  ["us", "compact-v4"],
  ["us", "compact"],
  ["us", "full"],
];

export async function warmPublicDailyExportCache(market, baseUrl = "http://127.0.0.1:3000", format = "compact-v2") {
  const normalizedMarket = String(market).trim().toLowerCase();
  if (!MARKET_CODES.has(normalizedMarket)) throw new Error("market must be kr or us");
  if (!FORMATS.has(format)) throw new Error("format must be compact, compact-v2, compact-v3, compact-v4, or full");

  const formatQuery = `?format=${format}`;
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/public/daily-export/${normalizedMarket}${formatQuery}`, {
    signal: AbortSignal.timeout(170_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`public daily export returned HTTP ${response.status}`);
  }
  if (response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/gzip") {
    await response.body?.cancel();
    throw new Error("public daily export did not return application/gzip");
  }

  let byteCount = 0;
  for await (const chunk of response.body ?? []) {
    byteCount += chunk.byteLength;
    if (byteCount > MAX_CACHED_RESPONSE_BYTES) {
      await response.body?.cancel();
      throw new Error(`public daily export exceeded the ${MAX_CACHED_RESPONSE_BYTES}-byte process-cache entry limit`);
    }
  }
  if (byteCount === 0) throw new Error("public daily export returned an empty body");

  const cacheStatus = response.headers.get("x-public-daily-export-cache") ?? "UNKNOWN";
  if (cacheStatus !== "MISS" && cacheStatus !== "HIT" && cacheStatus !== "STALE") {
    throw new Error(`public daily export cache status was ${cacheStatus}`);
  }
  console.info(`[deploy] public daily export ${normalizedMarket.toUpperCase()} ${format} warm completed`, { cacheStatus, gzipBytes: byteCount });
  return { market: normalizedMarket.toUpperCase(), format, cacheStatus, gzipBytes: byteCount };
}

export async function warmPublicDailyExportCaches(baseUrl = "http://127.0.0.1:3000") {
  const results = [];
  const errors = [];
  for (const [market, format] of WARM_TARGETS) {
    try {
      results.push(await warmPublicDailyExportCache(market, baseUrl, format));
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      errors.push(`${market.toUpperCase()} ${format}: ${message}`);
      console.error(`[deploy] public daily export ${market.toUpperCase()} ${format} warm failed: ${message}`);
    }
  }
  if (errors.length > 0) {
    throw new Error(`${errors.length} public daily export cache warm target(s) failed`);
  }
  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const market = process.argv[2];
  const warming = market === "all"
    ? warmPublicDailyExportCaches()
    : warmPublicDailyExportCache(market, undefined, process.argv[3] ?? "compact-v2");
  warming.catch((error) => {
    console.error(`[deploy] public daily export cache warm failed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  });
}

