import { getAccessToken, refreshAccessToken } from "@/lib/kis";
import { isKisTokenExpiredResponse } from "@/lib/kis-authorization";
import { loadKisApiConfig } from "@/lib/kis-api-config";
import { kisRequest } from "@/lib/kis-request-framework";

export type PaperCurrentQuote = {
  price: number;
  volume: number | null;
  cumulativeTradingValue: number | null;
  currency: "KRW" | "USD";
  receivedAt: string;
  timestampBasis: "REQUEST_RECEIVED";
};

const QUOTE_TTL_MS = 5_000;
const cache = new Map<string, { expiresAt: number; quote: PaperCurrentQuote }>();
const pending = new Map<string, Promise<PaperCurrentQuote | null>>();

function positiveNumber(value: unknown): number | null {
  if (value == null || String(value).trim() === "") return null;
  const parsed = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function nonNegativeNumber(value: unknown): number | null {
  if (value == null || String(value).trim() === "") return null;
  const parsed = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function parsePaperCurrentQuote(market: "KR" | "US", parsed: any, receivedAt: Date): PaperCurrentQuote | null {
  if (String(parsed?.rt_cd ?? "") !== "0") return null;
  const output = parsed?.output ?? parsed?.output1 ?? {};
  const price = positiveNumber(market === "KR" ? output.stck_prpr : output.last ?? output.t_prpr ?? output.price);
  if (price === null) return null;
  return {
    price,
    volume: nonNegativeNumber(market === "KR" ? output.acml_vol : output.tvol ?? output.evol),
    cumulativeTradingValue: nonNegativeNumber(market === "KR" ? output.acml_tr_pbmn : output.tamt ?? output.eamt),
    currency: market === "KR" ? "KRW" : "USD",
    receivedAt: receivedAt.toISOString(),
    timestampBasis: "REQUEST_RECEIVED",
  };
}

async function loadQuote(market: "KR" | "US", code: string, exchange: string): Promise<PaperCurrentQuote | null> {
  const token = await getAccessToken();
  if (!token) return null;
  let url: URL;
  let trId: string;
  if (market === "KR") {
    url = new URL(`${process.env.KIS_MODE === "mock" ? "https://openapivts.koreainvestment.com:29443" : "https://openapi.koreainvestment.com:9443"}/uapi/domestic-stock/v1/quotations/inquire-price`);
    url.searchParams.set("FID_COND_MRKT_DIV_CODE", "J");
    url.searchParams.set("FID_INPUT_ISCD", code);
    trId = "FHKST01010100";
  } else {
    const config = await loadKisApiConfig("us_trade_trend");
    url = new URL(`${process.env.KIS_MODE === "mock" ? "https://openapivts.koreainvestment.com:29443" : "https://openapi.koreainvestment.com:9443"}/uapi/overseas-price/v1/quotations/price`);
    url.searchParams.set("AUTH", config.AUTH ?? "");
    url.searchParams.set("EXCD", exchange);
    url.searchParams.set("SYMB", code);
    trId = "HHDFS00000300";
  }

  let response = await kisRequest<any>({ url, token, trId, timeoutMs: 8_000, debug: { feature: "paper-trading-current-quote", market, code } });
  if (isKisTokenExpiredResponse(response.response.status, response.parsed)) {
    const refreshedToken = await refreshAccessToken(token);
    if (!refreshedToken) return null;
    response = await kisRequest<any>({ url, token: refreshedToken, trId, timeoutMs: 8_000, debug: { feature: "paper-trading-current-quote", market, code } });
  }
  if (!response.response.ok) return null;
  return parsePaperCurrentQuote(market, response.parsed, new Date());
}

/** Read the latest KIS quote without persisting it; short TTL and single-flight limit public GET demand. */
export async function fetchPaperCurrentQuote(input: { market: "KR" | "US"; code: string; exchange: string }): Promise<PaperCurrentQuote | null> {
  const code = input.code.trim().toUpperCase();
  const exchange = input.exchange.trim().toUpperCase();
  const key = `${input.market}:${exchange}:${code}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.quote;
  const active = pending.get(key);
  if (active) return active;
  const request = loadQuote(input.market, code, exchange).then((quote) => {
    if (quote) cache.set(key, { quote, expiresAt: Date.now() + QUOTE_TTL_MS });
    return quote;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
