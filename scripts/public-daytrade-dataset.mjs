import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

const PUBLIC_DAILY_API_BASE_URL = process.env.PUBLIC_DAILY_API_BASE_URL?.replace(/\/$/, "") || "https://stockman.r-e.kr";
const KR_MARKET_CAP_FLOOR_KRW = 30_000_000_000;
const MAX_FUNDAMENTAL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = Math.max(25_000, Math.min(120_000, Number(process.env.PUBLIC_DAILY_REQUEST_TIMEOUT_MS) || 60_000));

export function selectPublicResearchTickers(market, rows, now = Date.now()) {
  const seen = new Set();
  return rows.flatMap((row) => {
    const ticker = row?.ticker;
    const code = typeof ticker?.code === "string" ? ticker.code.trim().toUpperCase() : "";
    const exchange = typeof ticker?.market === "string" ? ticker.market.trim().toUpperCase() : "";
    if (!code || !exchange || seen.has(`${exchange}:${code}`)) return [];
    if (market === "KR") {
      const cap = row?.marketCap;
      const fetchedAt = Date.parse(cap?.fetchedAt ?? "");
      const age = now - fetchedAt;
      if (cap?.currency !== "KRW" || !Number.isFinite(Number(cap?.value)) || Number(cap.value) <= KR_MARKET_CAP_FLOOR_KRW
        || !Number.isFinite(fetchedAt) || age < 0 || age > MAX_FUNDAMENTAL_AGE_MS) return [];
    }
    seen.add(`${exchange}:${code}`);
    return [{ market: exchange, code }];
  });
}

async function fetchJson(url, label) {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (response.ok) return response.json();
      if (![429, 502, 503, 504].includes(response.status) || attempt === 2) throw new Error(`${label}_HTTP_${response.status}`);
      const retryAfter = Number(response.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60_000) : 2_000 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    } catch (error) {
      if (error instanceof Error && /_HTTP_\d+$/.test(error.message)) throw error;
      if (attempt === 2 || !["TimeoutError", "AbortError", "TypeError"].includes(error?.name)) throw new Error(`${label}_${error?.name ?? "FETCH_FAILED"}`);
      await new Promise((resolve) => setTimeout(resolve, 2_000 * (attempt + 1)));
    }
  }
  throw new Error(`${label}_FETCH_FAILED`);
}

async function loadExport(market) {
  const response = await fetch(`${PUBLIC_DAILY_API_BASE_URL}/api/public/daily-export/${market.toLowerCase()}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`PUBLIC_DAILY_EXPORT_HTTP_${response.status}`);
  if (!response.headers.get("content-type")?.includes("application/gzip")) throw new Error("PUBLIC_DAILY_EXPORT_INVALID_CONTENT_TYPE");
  return JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString("utf8"));
}

export async function loadPublicDaytradeDataset({ market, now = Date.now(), concurrency = 1, onProgress }) {
  if (market !== "KR" && market !== "US") throw new Error("INVALID_MARKET");
  const exportRows = await loadExport(market);
  if (!Array.isArray(exportRows)) throw new Error("PUBLIC_DAILY_EXPORT_INVALID_SHAPE");
  const tickers = selectPublicResearchTickers(market, exportRows, now);
  if (!tickers.length) throw new Error("PUBLIC_RESEARCH_UNIVERSE_EMPTY");
  const batches = [];
  for (let index = 0; index < tickers.length; index += 100) batches.push(tickers.slice(index, index + 100));
  const items = [];
  let cursor = 0;
  const completedBatches = new Set();
  async function worker() {
    while (true) {
      const batchIndex = cursor++;
      if (batchIndex >= batches.length) return;
      const codes = batches[batchIndex].map((ticker) => ticker.code).join(",");
      const query = new URLSearchParams({ market, codes, limit: "300" });
      const payload = await fetchJson(`${PUBLIC_DAILY_API_BASE_URL}/api/public/daily-candles?${query}`, `PUBLIC_DAILY_CANDLES_BATCH_${batchIndex}`);
      if (!payload.ok || payload.source !== "OPERATING_DB_CACHE" || payload.market !== market || !Array.isArray(payload.items)) {
        throw new Error(`PUBLIC_DAILY_CANDLES_BATCH_${batchIndex}_INVALID_RESPONSE`);
      }
      items.push(...payload.items);
      completedBatches.add(batchIndex);
      onProgress?.({ completedBatches: completedBatches.size, totalBatches: batches.length, tickersReceived: items.length });
    }
  }
  const workerCount = Math.max(1, Math.min(Math.trunc(concurrency) || 1, 3, batches.length));
  await Promise.all(Array.from({ length: workerCount }, worker));

  const groups = new Map();
  let sourceRows = 0;
  let latestFetchedAt = null;
  const exportRowByTicker = new Map(exportRows.map((row) => [`${row.ticker?.market}:${row.ticker?.code}`, row]));
  for (const item of items) {
    if (!Array.isArray(item.candles)) continue;
    const rows = item.candles.flatMap((candle) => {
      const open = Number(candle.open), high = Number(candle.high), low = Number(candle.low), close = Number(candle.close), volume = Number(candle.volume);
      if (!(open > 0 && close > 0 && volume > 0 && high >= Math.max(open, close) && low <= Math.min(open, close) && high >= low)) return [];
      if (candle.fetchedAt && (!latestFetchedAt || candle.fetchedAt > latestFetchedAt)) latestFetchedAt = candle.fetchedAt;
      return [{ date: String(candle.date), open, high, low, close, volume }];
    }).sort((a, b) => a.date.localeCompare(b.date));
    if (!rows.length) continue;
    const key = `${item.market}:${item.code}`;
    groups.set(key, rows);
    sourceRows += rows.length;
  }
  if (!groups.size) throw new Error("PUBLIC_RESEARCH_CANDLES_EMPTY");
  const fetchedCapDates = market === "KR" ? tickers.map((ticker) => {
    const row = exportRowByTicker.get(`${ticker.market}:${ticker.code}`);
    return Date.parse(row?.marketCap?.fetchedAt ?? "");
  }).filter(Number.isFinite) : [];
  const digest = createHash("sha256");
  for (const key of [...groups.keys()].sort()) for (const row of groups.get(key)) {
    digest.update(`${key}|${row.date}|${row.open}|${row.high}|${row.low}|${row.close}|${row.volume}\n`);
  }
  return {
    groups,
    metadata: {
      source: "OPERATING_PUBLIC_API",
      market,
      tickersRequested: tickers.length,
      tickersWithCandles: groups.size,
      batchCount: batches.length,
      sourceRows,
      latestFetchedAt,
      marketCapSnapshotAsOf: fetchedCapDates.length ? new Date(Math.max(...fetchedCapDates)).toISOString() : null,
      marketCapFloorKrw: market === "KR" ? KR_MARKET_CAP_FLOOR_KRW : null,
      sourceSha256: digest.digest("hex"),
    },
  };
}
