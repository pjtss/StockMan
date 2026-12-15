import { getAccessToken, refreshAccessToken } from "@/lib/kis";
import { loadKisApiConfig } from "@/lib/kis-api-config";
import { buildKisAuthorization, isKisTokenExpiredResponse } from "@/lib/kis-authorization";
import { withKisRequestThrottle } from "@/lib/kis-request-throttle";

export type UsMinuteTurnoverRequest = {
  code: string;
  market?: string;
  maxPages?: number;
  logDiagnostics?: boolean;
};

export type UsMinuteTurnoverPoint = {
  index: number;
  time: string;
  observedAt: number | null;
  price: number;
  amount: number;
  cumulativeTradingValue?: number;
  volume?: number;
  high?: number;
  low?: number;
  bid?: number;
  ask?: number;
  raw: unknown;
};

export type UsMinuteTurnoverResponse = {
  ok: boolean;
  status: number;
  request: {
    method: "GET";
    url: string;
    headers: Record<string, string>;
  };
  response: {
    rawText: string;
    parsed: unknown;
  };
  points: UsMinuteTurnoverPoint[];
  pageCount?: number;
  complete?: boolean;
  paginationStopReason?: "exhausted" | "page_limit" | "invalid_cursor" | "page_error";
};

function asciiOnly(value: string | undefined | null, fallback = "") {
  const text = String(value ?? fallback);
  return /^[\x00-\x7F]*$/.test(text) ? text : fallback;
}

function parseNumber(value: unknown) {
  return Number(String(value ?? "").replace(/[^0-9.-]/g, "")) || 0;
}

function parseMinuteVolume(value: unknown): number | undefined {
  if (value == null || String(value).trim() === "") return undefined;
  const volume = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(volume) && volume >= 0 ? volume : undefined;
}

function parseJson(rawText: string) {
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

function parseWallClock(value: unknown) {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})$/);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6]) };
}

function wallClockInTimeZoneToEpoch(value: unknown, timeZone: string) {
  const parts = parseWallClock(value);
  if (!parts) return null;
  const desired = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let guess = desired;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const values = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second));
    guess += desired - represented;
  }
  return Number.isFinite(guess) ? guess : null;
}

function parseExplicitTimestamp(value: unknown) {
  const text = String(value ?? "").trim();
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function continuation(parsed: any) {
  const output1 = parsed?.output1 ?? {};
  const next = String(output1.next ?? output1.nextkey ?? output1.NEXT ?? "").trim();
  const more = String(output1.more ?? output1.MORE ?? "").trim();
  return { next, more, hasMore: more ? more !== "0" : Boolean(next) };
}

export function buildUsMinuteTurnoverUrl(code: string, market: string, config: Awaited<ReturnType<typeof loadKisApiConfig>>, next = "") {
  const params = new URLSearchParams({
    AUTH: asciiOnly(config.AUTH, ""),
    KEYB: asciiOnly(config.KEYB, ""),
    EXCD: market,
    SYMB: code,
    PINC: asciiOnly(config.FID_PW_DATA_INCU_YN, "N") || "N",
    NEXT: next,
    NREC: "120",
    FILL: "0",
    NMIN: "1",
  });
  return `https://openapi.koreainvestment.com:9443/uapi/overseas-price/v1/quotations/inquire-time-itemchartprice?${params.toString()}`;
}

export function parseUsMinuteTurnoverPoints(parsed: any): UsMinuteTurnoverPoint[] {
  const output = Array.isArray(parsed?.output)
    ? parsed.output
    : Array.isArray(parsed?.output2)
      ? parsed.output2
      : parsed?.output ?? parsed?.output1 ?? {};
  const rows = Array.isArray(output) ? output : Array.isArray(output?.data) ? output.data : [];
  return rows
    .map((row: any, index: number) => {
      const koreaDateTime = row.kymd && row.khms ? `${row.kymd}T${row.khms}` : "";
      const exchangeDateTime = row.xymd && row.xhms ? `${row.xymd}T${row.xhms}` : "";
      const explicitTime = row.time ?? row.datetime ?? row.timestamp ?? row.date;
      return ({
      index,
      time: String(koreaDateTime || exchangeDateTime || row.stck_cntg_hour || explicitTime || "").trim(),
      observedAt: wallClockInTimeZoneToEpoch(koreaDateTime, "Asia/Seoul")
        ?? wallClockInTimeZoneToEpoch(exchangeDateTime, "America/New_York")
        ?? parseExplicitTimestamp(explicitTime),
      price: parseNumber(row.last ?? row.price ?? row.stck_prpr ?? row.close ?? row.cprc),
      amount: parseNumber(
        row.tamnt ?? row.acml_tr_pbmn ?? row.acml_tr_value ?? row.trade_amount ?? row.pbmn ??
        row.amount ?? row.tvol ?? row.cum_amount ?? row.cumTradeAmount ?? row.cntg_pbmn ?? row.value ?? row.eamt ?? row.evol
      ),
      cumulativeTradingValue: parseNumber(row.tamnt ?? row.acml_tr_pbmn ?? row.acml_tr_value ?? row.cum_amount ?? row.cumTradeAmount) || undefined,
      // MVP turnover uses the value traded during this minute. Never fall
      // back to tvol/acml_* here: those are cumulative session fields and
      // summing them across five observations would overstate turnover.
      volume: parseMinuteVolume(row.evol ?? row.volume ?? row.cntg_vol ?? row.cntg_volume),
      high: parseNumber(row.high ?? row.hprc ?? row.high_price ?? row.hts_high) || undefined,
      low: parseNumber(row.low ?? row.lprc ?? row.low_price ?? row.hts_low) || undefined,
      bid: parseNumber(row.pbid ?? row.bid) || undefined,
      ask: parseNumber(row.pask ?? row.ask) || undefined,
      raw: row,
    });
    })
    .filter((row: UsMinuteTurnoverPoint) => row.price > 0 || row.amount > 0);
}

export async function fetchUsMinuteTurnover({ code: rawCode, market: rawMarket = "AMS", maxPages = 10, logDiagnostics = true }: UsMinuteTurnoverRequest): Promise<UsMinuteTurnoverResponse | null> {
  const code = rawCode.trim().toUpperCase();
  const config = await loadKisApiConfig("us_turnover_trend");
  const market = rawMarket.trim().toUpperCase();
  const appkey = asciiOnly(process.env.KIS_APPKEY);
  const appsecret = asciiOnly(process.env.KIS_APPSECRET);
  const contentType = asciiOnly(config.content_type, "application/json; charset=utf-8");
  const trId = asciiOnly(config.tr_id, "HHDFS76950200") || "HHDFS76950200";
  const custtype = asciiOnly(config.custtype, "P") || "P";

  async function fetchOnce(token: string, next = "") {
    const url = buildUsMinuteTurnoverUrl(code, market, config, next);
    const response = await withKisRequestThrottle(() => fetch(url, {
      method: "GET",
      headers: {
        "content-type": contentType,
        Authorization: buildKisAuthorization(token),
        appkey,
        appsecret,
        tr_id: trId,
        custtype,
        tr_cont: "",
      },
      signal: AbortSignal.timeout(8_000),
    }));
    const rawText = await response.text();
    return { response, rawText, parsed: parseJson(rawText), url };
  }

  let token = await getAccessToken();
  if (!token) return null;
  let result = await fetchOnce(token);
  if (isKisTokenExpiredResponse(result.response.status, result.parsed)) {
    token = await refreshAccessToken(token);
    if (!token) return null;
    result = await fetchOnce(token);
  }

  const initialResponseOk = result.response.ok && result.parsed?.rt_cd === "0";
  const allPoints = initialResponseOk ? [...parseUsMinuteTurnoverPoints(result.parsed)] : [];
  let pageCount = 1;
  let cursor = initialResponseOk ? continuation(result.parsed) : { next: "", more: "", hasMore: false };
  let next = cursor.hasMore ? cursor.next : "";
  let complete = initialResponseOk && !cursor.hasMore;
  let paginationStopReason: NonNullable<UsMinuteTurnoverResponse["paginationStopReason"]> = !initialResponseOk
    ? "page_error" : !cursor.hasMore ? "exhausted" : next ? "page_limit" : "invalid_cursor";
  while (next && pageCount < Math.max(1, Math.min(10, Math.floor(maxPages)))) {
    const page = await fetchOnce(token, next);
    const pagePoints = parseUsMinuteTurnoverPoints(page.parsed);
    if (!page.response.ok || page.parsed?.rt_cd !== "0" || pagePoints.length === 0) { paginationStopReason = "page_error"; break; }
    allPoints.push(...pagePoints); pageCount += 1;
    const following = continuation(page.parsed);
    if (!following.hasMore) { complete = true; paginationStopReason = "exhausted"; break; }
    if (!following.next || following.next === next) { paginationStopReason = "invalid_cursor"; break; }
    next = following.next;
  }
  if (logDiagnostics) {
    console.info("[US-TURNOVER] request", { endpoint: new URL(result.url).pathname, market, code, trId, contentType, pageCount });
    console.info("[US-TURNOVER] response summary", {
      status: result.response.status,
      rawBytes: Buffer.byteLength(result.rawText, "utf8"),
      pointCount: allPoints.length,
    });
  }

  return {
    ok: initialResponseOk,
    status: result.response.status,
    request: {
      method: "GET",
      url: result.url,
      headers: {
        authorization: "Bearer <masked>",
        appkey: "<masked>",
        appsecret: "<masked>",
        "content-type": contentType,
        tr_id: trId,
        custtype,
        tr_cont: "",
      },
    },
    response: { rawText: result.rawText, parsed: result.parsed },
    points: allPoints,
    pageCount,
    complete,
    paginationStopReason,
  };
}
