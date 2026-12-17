import { readFile, readdir } from "node:fs/promises";
import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const root = process.cwd();
const apiRoot = join(root, "app", "api");
const inventoryPath = join(root, "docs", "api", "route-inventory.json");
const openApiPath = join(root, "public", "openapi.json");
const methodsPattern = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*=/g;
const excludedPath = /\/(?:admin|debug|cron|internal|local)(?:\/|$)/i;
const userPath = /\/(?:auth|watchlist|push)(?:\/|$)/i;
const requestAuthenticationPattern = /(?:headers\.get\(["'](?:authorization|x-api-key|x-daily-cache-key|cookie)["']\)|cookies\s*\(\s*\)|getServerSession|requireAdminSession|isCronRequestAuthorized|DAILY_CACHE_READ_API_KEY|verifyBbExportToken|(?:is)?authorized\s*\(|requireApiAuth\s*\(|requireAuth\s*\(|verifyApiKey\s*\(|validateApiKey\s*\()/i;
const publicDailyCacheActionPaths = new Set([
  "/api/public/daily-cache/kr/refresh",
  "/api/public/daily-cache/us/refresh",
]);
const publicPriceRuleWritePaths = new Map([
  ["/api/public/price-detection/rules/write", ["POST"]],
  ["/api/public/price-detection/rules/{id}", ["DELETE", "PATCH", "PUT"]],
]);
const publicKisDataPaths = new Set([
  "/api/kis/detection-candidates", "/api/kis/detection-scan", "/api/kis/financial-ratios",
  "/api/kis/investment-opinion", "/api/kis/market-flow", "/api/kis/market-funds",
  "/api/kis/market-investor-flow", "/api/kis/program-flow", "/api/kis/us-industry",
  "/api/kis/us-ranking", "/api/kis/us-search",
]);
const publicDailyCacheActionHelper = "lib/public-daily-cache-refresh.ts";
const publicDailyCacheCronPaths = [
  "app/api/cron/kr-daily-cache/route.ts",
  "app/api/cron/us-daily-cache/route.ts",
];

async function routeFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await routeFiles(path));
    else if (entry.isFile() && entry.name === "route.ts") files.push(path);
  }
  return files;
}

function routePath(file) {
  const suffix = relative(apiRoot, file).split(sep).join("/").replace(/\/route\.ts$/, "");
  return `/api/${suffix.replace(/\[\.\.\.(\w+)\]/g, "{$1}").replace(/\[\[\.\.\.(\w+)\]\]/g, "{$1}").replace(/\[(\w+)\]/g, "{$1}")}`;
}

function apiPath(file) {
  const path = routePath(file);
  // Next.js resolves /latest as a static segment under /reports; the shared
  // report handler accepts type=... and hours=..., so both surfaces are one path.
  if (path === "/api/reports/latest") return "/api/reports";
  return path;
}

function accessFor(path, source, methods) {
  if (publicPriceRuleWritePaths.has(path)) return "public-price-rule-write";
  if (publicDailyCacheActionPaths.has(path)) return "public-action";
  if (publicKisDataPaths.has(path)) return "public-kis-data";
  if (path === "/api/events/collect") return requestAuthenticationPattern.test(source) ? "internal-or-operator" : "public-write-source-materialization";
  if (/requireAdminSession/.test(source)) return "admin-session";
  if (/isCronRequestAuthorized/.test(source)) return "cron-guarded";
  if (/DAILY_CACHE_READ_API_KEY/.test(source)) return "service-bearer";
  if (excludedPath.test(path)) return "internal-or-operator";
  if (userPath.test(path)) return "user-session-or-user-data";
  if (/webhook|interactions/.test(path)) return "provider-webhook";
  if (/verifyBbExportToken/.test(source)) return "signed-link";
  if (/writeKisSignalSnapshot|issueKisRealtimeApprovalKey|\.insert\s*\(|\.update\s*\(|\.delete\s*\(|\.upsert\s*\(/.test(source)) return "read-with-side-effect";
  if (methods.some((method) => method !== "GET" && method !== "HEAD" && method !== "OPTIONS")) return "write-or-action";
  return "public-read-candidate";
}

function titleFromPath(path) {
  const tail = path.replace(/^\/api\//, "").replace(/[{}]/g, "").split("/").filter(Boolean);
  return `${tail.map((part) => part.split(/[-_]/).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")).join(" / ")} API`;
}

function queryParameters(source, path) {
  const names = new Set([...source.matchAll(/(?:searchParams|params)\.(?:get|has)\(["']([^"']+)["']\)/g)].map((match) => match[1]));
  const manual = {
    "/api/public/daily-candles": {
      market: { type: "string", enum: ["KR", "US", "KOSPI", "KOSDAQ", "NAS", "NYS", "AMS"], required: true },
      universe: { type: "boolean", description: "true이면 운영 공식 활성 COMMON_STOCK 종목 목록을 페이지 조회합니다. code/codes와 함께 사용할 수 없습니다." },
      offset: { type: "integer", minimum: 0, default: 0, description: "universe=true 페이지 시작 위치." },
      pageSize: { type: "integer", minimum: 1, maximum: 100, default: 100, description: "universe=true 페이지 크기." },
      code: { type: "string", description: "단일 종목 코드. codes와 함께 쓰지 않습니다." },
      codes: { type: "string", description: "쉼표로 구분한 최대 100개 종목 코드." },
      timeframe: { type: "string", enum: ["D", "W", "M"], default: "D" },
      limit: { type: "integer", minimum: 1, maximum: 300, default: 120 },
      format: { type: "string", enum: ["json", "gzip"], default: "json", description: "gzip은 UTF-8 JSON을 application/gzip 파일로 반환합니다. 오류 응답은 JSON입니다." },
    },
    "/api/public/price-detection/rules": {},
    "/api/public/instrument-fundamentals": {
      market: { type: "string", enum: ["KR", "US", "KOSPI", "KOSDAQ", "NAS", "NASDAQ", "NYS", "NYSE", "AMS", "AMEX"] },
      codes: { type: "string", description: "쉼표 구분 1~100개 종목 코드." },
    },
    "/api/public/instrument-fundamentals-coverage": {
      market: { type: "string", enum: ["KR", "US"], required: true },
      freshnessHours: { type: "integer", minimum: 1, maximum: 720, default: 72, description: "신선 스냅샷 판단 기준 시간." },
    },
    "/api/public/us-stock-metadata": {
      ticker: { type: "string", pattern: "^[A-Z][A-Z0-9.-]{0,14}$", required: true, description: "활성 미국 보통주 canonical ticker. 대소문자는 무시하며 점/하이픈은 변환하지 않습니다." },
    },
    "/api/public/market-intelligence": {
      ticker: { type: "string", description: "선택적 정확 티커 필터." },
      from: { type: "string", format: "date", description: "UTC 기준 시작 날짜(포함)." },
      to: { type: "string", format: "date", description: "UTC 기준 종료 날짜(미포함)." },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
    },
    "/api/public/market-impact-events": {
      date: { type: "string", format: "date", description: "단일 이벤트 날짜. from/to와 함께 사용할 수 없습니다." },
      from: { type: "string", format: "date", description: "포함 시작일. to와 함께 사용합니다." },
      to: { type: "string", format: "date", description: "포함 종료일. from과 함께 사용합니다." },
      market: { type: "string", enum: ["KR", "US"] },
      ticker: { type: "string", pattern: "^[A-Z0-9._-]{1,32}$" },
      status: { type: "string", enum: ["REPORTED", "CONFIRMED_SCHEDULED", "ESTIMATED", "COMPLETED", "CANCELLED"] },
      eventType: { type: "string", pattern: "^[A-Z][A-Z0-9_]{0,63}$" },
      limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
      cursor: { type: "string", maxLength: 1024, description: "이전 응답의 nextCursor. 동일한 필터와 limit로 전달합니다." },
    },
    "/api/public/market-impact-event-occurrences": {
      date: { type: "string", format: "date", description: "일정 발생일 단일 날짜. from/to와 함께 사용할 수 없습니다." },
      from: { type: "string", format: "date", description: "일정 발생일 포함 시작일." },
      to: { type: "string", format: "date", description: "일정 발생일 포함 종료일." },
      market: { type: "string", enum: ["KR", "US"] },
      ticker: { type: "string", pattern: "^[A-Z0-9._-]{1,32}$" },
      status: { type: "string", enum: ["REPORTED", "CONFIRMED_SCHEDULED", "ESTIMATED", "COMPLETED", "CANCELLED"], description: "개별 keyDate 일정 상태." },
      eventType: { type: "string", pattern: "^[A-Z][A-Z0-9_]{0,63}$" },
      limit: { type: "integer", minimum: 1, maximum: 500, default: 100 },
      cursor: { type: "string", maxLength: 1024, description: "이전 응답 nextCursor. 동일한 필터와 limit을 유지합니다." },
    },
    "/api/scan/us-obv-divergence": {
      page: { type: "integer", minimum: 1, maximum: 100000, default: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      signalType: { type: "string", enum: ["ALL", "BOTH", "PIVOT", "TREND"], default: "ALL" },
      quality: { type: "string", enum: ["ALL", "HIGH", "STANDARD", "REVIEW"], default: "ALL" },
      sort: { type: "string", enum: ["priority", "liquidity", "obv", "priceDrop"], default: "priority" },
      minDollarVolume20d: { type: "number", minimum: 0, default: 0 },
    },
    "/api/public/us-smallcap-shares": {
      ticker: { type: "string", pattern: "^[A-Z][A-Z0-9./-]{0,14}$" },
      market: { type: "string", enum: ["NAS", "NASDAQ", "NYS", "NYSE", "AMS", "AMEX"] },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 100 },
      cursor: { type: "string", description: "다음 페이지 커서. ticker 지정 시 사용할 수 없습니다." },
      minMarketCapUsd: { type: "number", minimum: 0, maximum: 100000000 },
      maxMarketCapUsd: { type: "number", exclusiveMinimum: 0, maximum: 100000000, default: 100000000 },
      minShares: { type: "string", pattern: "^\\d+$" },
      maxSharesExclusive: { type: "string", pattern: "^\\d+$" },
      sharesBasis: { type: "string", enum: ["sec_latest", "reviewed"], default: "sec_latest" },
    },
    "/api/dart/contract": { rceptNo: { type: "string", pattern: "^\\d{14}$", required: true, description: "14자리 DART 접수번호." } },
    "/api/dart/history": { company: { type: "string", minLength: 1, maxLength: 200, required: true } },
    "/api/disclosures": {
      date: { type: "string", format: "date", description: "hours 생략 시 서울 날짜 범위." },
      asOf: { type: "string", format: "date-time", description: "UTC 기준 조회 시각." },
      hours: { type: "integer", minimum: 1, maximum: 24, description: "지정하면 date 대신 최근 시간 범위." },
      source: { type: "string", default: "ALL", description: "ALL, RSS, STOCKTITAN, NASDAQ, NASDAQ_TRADER, GLOBENEWSWIRE, SEC_EDGAR, KRX_KIND, NEWSIS, MK, HANKYUNG, ETODAY, DART, SEC." },
      q: { type: "string", maxLength: 120, description: "제목·요약·본문 발췌·회사명·티커·접수번호 검색어." },
      page: { type: "integer", minimum: 1, default: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 500, description: "limit 별칭." },
      limit: { type: "integer", minimum: 1, maximum: 500, description: "pageSize 별칭." },
    },
    "/api/events": {
      view: { type: "string", enum: ["report"], description: "report이면 공개 보고서 조회 응답을 반환합니다. 생략 시 이벤트 목록 응답." },
      hours: { type: "integer", enum: [1, 12, 24, 168], description: "공식 발생 시각 기준 rolling window. from/to와 함께 사용할 수 없습니다." },
      from: { type: "string", format: "date-time", description: "포함 UTC 시작 시각." },
      to: { type: "string", format: "date-time", description: "포함 UTC 종료 시각." },
      ticker: { type: "string", pattern: "^[A-Z][A-Z0-9.-]{0,9}$" },
      eventType: { type: "string", maxLength: 40 },
      grade: { type: "string", enum: ["A", "B", "C", "EXCLUDED"] },
      verificationStatus: { type: "string", enum: ["VERIFIED", "UNVERIFIED", "REJECTED"] },
      dilutionRisk: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "UNKNOWN"] },
      sort: { type: "string", enum: ["latest", "importance"], default: "latest" },
      page: { type: "integer", minimum: 1, default: 1 },
      pageSize: { type: "integer", minimum: 1, maximum: 100, default: 50 },
    },
    "/api/reports": {
      type: { type: "string", enum: ["bullish", "daily", "ticker", "dilution", "collection"], default: "bullish" },
      hours: { type: "integer", enum: [1, 12, 24, 168] },
      date: { type: "string", format: "date", description: "KST 달력일 보고서 날짜." },
      ticker: { type: "string", pattern: "^[A-Z][A-Z0-9.-]{0,9}$" },
    },
    "/api/domestic-financial-export": { format: { type: "string", enum: ["raw", "llm"], default: "normalized" } },
    "/api/stock/chart": {
      code: { type: "string", minLength: 1, maxLength: 64, required: true },
      company: { type: "string", maxLength: 200 },
      market: { type: "string", enum: ["KR", "US"], description: "생략 시 코드로 시장 추정, 기본 KR." },
      exchange: { type: "string", enum: ["KOSPI", "KOSDAQ", "NAS", "NYS", "AMS"] },
      timeframe: { type: "string", enum: ["D", "W", "M"], default: "D" },
    },
    "/api/stock/lookup": { market: { type: "string", enum: ["KR", "US"], default: "KR" }, codes: { type: "string", description: "쉼표 구분 최대 100개 코드." } },
    "/api/kis/investor-flow": {
      code: { type: "string", pattern: "^\\d{6}$", required: true },
      market: { type: "string", default: "J" },
      mode: { type: "string", enum: ["investor", "estimate", "program"], default: "investor" },
    },
    "/api/scan/daytrade": { market: { type: "string", enum: ["KR", "US"], default: "US" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 30, description: "최종 반환 종목 수 상한. RVOL≥2와 최신 완료 60분봉 종가≥EMA(10)만 통과 조건으로 적용합니다. 2~100은 비동기 전체 후보 스캔이며 HTTP 202 응답의 같은 URL을 다시 호출해 완료 결과를 조회합니다." } },
    "/api/scan/intraday-rvol-ema10": { market: { type: "string", enum: ["ALL", "KR", "US"], default: "ALL", description: "시장 필터. 생략하면 국내·미국을 함께 조회합니다." } },
    "/api/stock/us/mfi-oversold": { period: { type: "integer", minimum: 2, maximum: 200 }, threshold: { type: "number", minimum: 0, maximum: 100 } },
    "/api/stock/us/news": {
      ticker: { type: "string", minLength: 1, maxLength: 32, required: true },
      period: { type: "string", enum: ["today", "3d", "7d", "1m"], default: "today" },
      exchange: { type: "string", enum: ["NAS", "NYS", "AMS"] },
    },
    "/api/stock/us/news-radar": { date: { type: "string", format: "date" }, time: { type: "string" } },
    "/api/stock/us/top-rising": {
      excd: { type: "string" }, gubn: { type: "string" }, nday: { type: "string" },
      volRang: { type: "string", default: "0" },
    },
  };
  const definitions = manual[path] ?? {};
  return [...names].sort().map((name) => {
    const definition = definitions[name] ?? { type: "string", description: "요청 query parameter. 허용값과 기본값은 구현 파일을 확인하세요." };
    const { required = false, ...schema } = definition;
    return { name, in: "query", required, schema, ...(definition.description ? { description: definition.description } : {}) };
  });
}

function responseSchema(path) {
  const generic = { type: "object", additionalProperties: true };
  const dailyCandle = { type: "object", required: ["date", "open", "high", "low", "close", "volume", "tradingValue", "fetchedAt"], properties: { date: { type: "string", pattern: "^\\d{8}$", description: "거래일 YYYYMMDD" }, open: { type: "number" }, high: { type: "number" }, low: { type: "number" }, close: { type: "number" }, volume: { type: "number" }, tradingValue: { type: "number", description: "KR: KIS acml_tr_pbmn 원문 누적 거래대금(원). 원문 값이 없는 레거시 행은 close × volume 대체값." }, fetchedAt: { type: ["string", "null"], format: "date-time" } } };
  const priceRule = { type: "object", required: ["id", "market", "exchange", "code", "name", "ruleType", "threshold", "enabled", "createdAt", "updatedAt"], properties: {
    id: { type: "string" }, market: { type: "string", enum: ["KR", "US"] }, exchange: { type: "string" },
    code: { type: "string" }, name: { type: "string" }, ruleType: { type: "string", enum: ["PRICE_ABOVE", "PRICE_BELOW", "CROSS_ABOVE", "CROSS_BELOW", "CHANGE_RATE_ABOVE", "CHANGE_RATE_BELOW"] },
    threshold: { type: "number" }, enabled: { type: "boolean" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" },
  } };
  const ratioRow = { type: "object", required: ["ok", "source", "market", "code", "type", "period", "collectedAt", "rows", "diagnostics"], properties: {
    ok: { type: "boolean" }, source: { const: "KIS" }, market: { const: "KR" }, code: { type: "string" },
    type: { type: "string", enum: ["financial", "growth", "profit", "stability", "balance-sheet", "income-statement", "other-major"] },
    period: { type: "string", enum: ["annual", "quarter"] }, collectedAt: { type: "string", format: "date-time" },
    rows: { type: "array", items: { type: "object", additionalProperties: true } },
    diagnostics: { type: "object", properties: { status: { type: "integer" }, rtCd: { type: ["string", "null"] }, msgCd: { type: ["string", "null"] } } },
  } };
  const schemas = {
    "/api/public/api-manual": { type: "object", required: ["ok", "schemaVersion", "source", "indexVersion", "searchVersion", "total", "returned", "items", "nextCursor"], properties: {
      ok: { const: true }, schemaVersion: { type: "string" }, source: { type: "string" }, indexVersion: { type: "string", pattern: "^[a-f0-9]{64}$" },
      searchVersion: { type: "string" }, openApiVersion: { type: "string" }, query: { type: "object", additionalProperties: true },
      tags: { type: "array", items: { type: "string" } }, categories: { type: "array", items: { type: "object", required: ["id", "title", "description"], properties: { id: { type: "string" }, title: { type: "string" }, description: { type: "string" } } } },
      total: { type: "integer" }, returned: { type: "integer" }, nextCursor: { type: ["string", "null"] },
      items: { type: "array", items: { type: "object", required: ["id", "path", "method", "category", "request", "authentication", "responses", "relatedDocuments"], properties: {
        id: { type: "string" }, path: { type: "string" }, method: { type: "string" }, category: { type: "string" },
        tags: { type: "array", items: { type: "string" } }, summary: { type: "string" }, description: { type: "string" },
        request: { type: "object", properties: { pathParameters: { type: "array", items: { type: "object", additionalProperties: true } }, queryParameters: { type: "array", items: { type: "object", additionalProperties: true } }, headers: { type: "array", items: { type: "object", additionalProperties: true } }, body: { type: ["object", "null"], additionalProperties: true } } },
        authentication: { type: "object", properties: { required: { type: "boolean" }, schemes: { type: "array", items: {} }, accessClassification: { type: "string" } } },
        responses: { type: "array", items: { type: "object", additionalProperties: true } },
        relatedDocuments: { type: "array", items: { type: "object", required: ["id", "title", "url"], properties: { id: { type: "string" }, title: { type: "string" }, url: { type: "string" } } } },
        sourcePath: { type: ["string", "null"] }, sourceUrl: { type: ["string", "null"] },
      } } },
    } },
    "/api/public/document-catalog": { type: "object", required: ["ok", "schemaVersion", "query", "categories", "total", "returned", "items", "nextCursor"], properties: {
      ok: { const: true }, schemaVersion: { type: "string" }, query: { type: "object", additionalProperties: true },
      categories: { type: "array", items: { type: "object", additionalProperties: true } }, total: { type: "integer" }, returned: { type: "integer" }, nextCursor: { type: ["string", "null"] },
      items: { type: "array", items: { type: "object", required: ["id", "title", "category", "url", "related"], properties: {
        id: { type: "string" }, title: { type: "string" }, category: { type: "string" }, format: { type: "string" },
        description: { type: "string" }, url: { type: "string" }, indexUrl: { type: "string" }, sourcePath: { type: "string" },
        related: { type: "array", items: { type: "object", additionalProperties: true } },
      } } },
    } },
    "/api/kis/market-funds": { type: "object", required: ["ok", "source", "market", "code", "signalType", "date", "collectedAt", "rows", "diagnostics"], properties: {
      ok: { type: "boolean" }, source: { const: "KIS" }, market: { const: "KR" }, code: { const: "MARKET" }, signalType: { const: "market_funds" },
      date: { type: ["string", "null"], pattern: "^\\d{8}$" }, collectedAt: { type: "string", format: "date-time" },
      rows: { type: "array", items: { type: "object", additionalProperties: true } },
      diagnostics: { type: "object", properties: { status: { type: "integer" }, rtCd: { type: ["string", "null"] }, msgCd: { type: ["string", "null"] } } },
    } },
    "/api/kis/investment-opinion": { type: "object", required: ["ok", "source", "market", "code", "startDate", "endDate", "collectedAt", "rows", "diagnostics"], properties: {
      ok: { type: "boolean" }, source: { const: "KIS" }, market: { const: "KR" }, code: { type: "string" },
      startDate: { type: "string", pattern: "^\\d{8}$" }, endDate: { type: "string", pattern: "^\\d{8}$" }, collectedAt: { type: "string", format: "date-time" },
      rows: { type: "array", items: { type: "object", additionalProperties: true } },
      diagnostics: { type: "object", properties: { status: { type: "integer" }, rtCd: { type: ["string", "null"] }, msgCd: { type: ["string", "null"] } } },
    } },
    "/api/public/price-detection/rules": { type: "object", required: ["ok", "rules"], properties: { ok: { const: true }, rules: { type: "array", items: priceRule } } },
    "/api/kis/financial-ratios": { oneOf: [ratioRow, { type: "object", required: ["ok", "source", "market", "codes", "type", "period", "collectedAt", "items"], properties: {
      ok: { type: "boolean" }, source: { const: "KIS" }, market: { const: "KR" }, codes: { type: "array", items: { type: "string" } },
      type: { type: "string" }, period: { type: "string" }, collectedAt: { type: "string", format: "date-time" }, items: { type: "array", items: ratioRow },
    } }] },
    "/api/scan/intraday-rvol-ema10": { type: "object", required: ["ok", "source", "checkedAt", "criteria", "universeCoverage", "candidateCount", "results"], properties: { ok: { const: true }, source: { type: "string" }, checkedAt: { type: "string", format: "date-time" }, criteria: { type: "object", additionalProperties: true }, universeCoverage: { type: "object", additionalProperties: { type: "integer" } }, candidateCount: { type: "integer" }, results: { type: "array", items: { type: "object", required: ["market", "code", "name", "rvol", "rvolTimeframe", "dailyVolume", "prior20DailyAverageVolume", "dailyCandle", "close", "ema10", "timeframe", "candle"], properties: { market: { type: "string" }, code: { type: "string" }, name: { type: "string" }, rvol: { type: "number", minimum: 2 }, rvolTimeframe: { const: "D" }, dailyVolume: { type: "number" }, prior20DailyAverageVolume: { type: "number" }, dailyCandle: { type: "object", required: ["tradingDate", "updatedAt"], properties: { tradingDate: { type: "string", pattern: "^\\\\d{8}$" }, updatedAt: { type: ["string", "null"], format: "date-time" } } }, close: { type: "number" }, ema10: { type: "number" }, timeframe: { const: "60m" }, historyBars: { type: "integer", minimum: 10 }, candle: { type: "object", required: ["tradingDate", "tradingTime", "timeZone", "updatedAt"], properties: { tradingDate: { type: "string", pattern: "^\\d{8}$" }, tradingTime: { type: "string", pattern: "^\\d{4}$" }, timeZone: { type: "string", enum: ["Asia/Seoul", "America/New_York"] }, updatedAt: { type: ["string", "null"], format: "date-time" } } } } } } } },
    "/api/events": { oneOf: [{ type: "object", required: ["ok", "query", "timezone", "items", "total", "page", "pageSize", "hasMore"], properties: { ok: { const: true }, query: { type: "object", additionalProperties: true }, timezone: { type: "string" }, items: { type: "array", items: { type: "object", required: ["id", "title", "eventType", "verificationStatus", "sourceUrl"], properties: { id: { type: "string" }, ticker: { type: ["string", "null"] }, title: { type: "string" }, eventType: { type: "string" }, publishedAt: { type: ["string", "null"], format: "date-time" }, acceptedAt: { type: ["string", "null"], format: "date-time" }, bullishGrade: { type: ["string", "null"], enum: ["A", "B", "C", "EXCLUDED", null] }, verificationStatus: { type: "string", enum: ["VERIFIED", "UNVERIFIED", "REJECTED"] }, sourceUrl: { type: "string", format: "uri" } } } }, total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" }, hasMore: { type: "boolean" } } }, { type: "object", required: ["ok", "reportType", "asOf", "timezone", "count", "markdown", "items"], properties: { ok: { const: true }, reportType: { type: "string" }, asOf: { type: "string", format: "date-time" }, timezone: { const: "Asia/Seoul" }, count: { type: "integer" }, markdown: { type: "string" }, items: { type: "array", items: { type: "object", additionalProperties: true } } } }] },
    "/api/events/{id}": { type: "object", required: ["ok", "event"], properties: { ok: { const: true }, event: { type: "object", additionalProperties: true } } },
    "/api/events/{id}/history": { type: "object", required: ["ok", "eventId", "history"], properties: { ok: { const: true }, eventId: { type: "string" }, history: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/reports": { type: "object", required: ["ok", "reportType", "asOf", "timezone", "count", "markdown", "items"], properties: { ok: { const: true }, reportType: { type: "string" }, asOf: { type: "string", format: "date-time" }, timezone: { const: "Asia/Seoul" }, count: { type: "integer" }, markdown: { type: "string" }, items: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/reports/latest": { type: "object", required: ["ok", "reportType", "asOf", "timezone", "count", "markdown", "items"], properties: { ok: { const: true }, reportType: { type: "string" }, asOf: { type: "string", format: "date-time" }, timezone: { const: "Asia/Seoul" }, count: { type: "integer" }, markdown: { type: "string" }, items: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/collection-status": { type: "object", required: ["ok", "asOf", "sources"], properties: { ok: { const: true }, asOf: { type: "string", format: "date-time" }, sources: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/health": { type: "object", required: ["status", "checkedAt", "responseTimeMs", "requestId"], properties: { status: { type: "string", enum: ["ok", "degraded"] }, checkedAt: { type: "string", format: "date-time" }, responseTimeMs: { type: "integer" }, requestId: { type: "string" } } },
    "/api/stock/lookup": { type: "object", required: ["names"], properties: { names: { type: "object", additionalProperties: { type: "string" } } } },
    "/api/disclosures": { type: "object", properties: { ok: { type: "boolean" }, date: { type: ["string", "null"], format: "date" }, window: { type: ["object", "null"] }, source: { type: "string" }, sort: { const: "publishedAt_desc" }, page: { type: ["integer", "null"] }, pageSize: { type: ["integer", "null"] }, items: { type: "array", items: { type: "object", additionalProperties: true, properties: { source: { type: "string" }, sourceType: { type: "string" }, title: { type: "string" }, summary: { type: "string" }, link: { type: "string" }, publishedAt: { type: ["string", "null"], format: "date-time" }, companyNames: { type: "array", items: { type: "string" } }, tickers: { type: "array", items: { type: "string" } }, contentStatus: { type: "string", enum: ["FULL", "METADATA_ONLY"] } } } }, total: { type: "integer" }, hasMore: { type: "boolean" } } },
    "/api/dart/ranking": { type: "object", properties: { fetchedAt: { type: "string", format: "date-time" }, items: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/dart/contract": { type: ["object", "null"], additionalProperties: true, description: "null means the filing has no matching contract details." },
    "/api/dart/history": { type: "array", items: { type: "object", properties: { title: { type: "string" }, judgment: { type: "string" }, publishedAt: { type: "string", format: "date-time" }, link: { type: "string" } } } },
    "/api/public/daily-candles": { oneOf: [
      { type: "object", required: ["ok", "source", "market", "code", "timeframe", "candles", "metadata"], properties: { ok: { const: true }, source: { const: "OPERATING_DB_CACHE" }, market: { type: "string" }, code: { type: "string" }, timeframe: { type: "string", enum: ["D", "W", "M"] }, candles: { type: "array", items: dailyCandle }, metadata: { type: "object", properties: { latestCandleDate: { type: ["string", "null"], format: "date" }, dataUpdatedAt: { type: ["string", "null"], format: "date-time" }, returnedCount: { type: "integer" } } } } },
      { type: "object", required: ["ok", "source", "market", "timeframe", "items"], properties: { ok: { const: true }, source: { const: "OPERATING_DB_CACHE" }, market: { type: "string" }, timeframe: { type: "string", enum: ["D", "W", "M"] }, items: { type: "array", items: { type: "object", properties: { market: { type: "string" }, code: { type: "string" }, name: { type: "string" }, candles: { type: "array", items: dailyCandle }, metadata: { type: "object", properties: { latestCandleDate: { type: ["string", "null"], format: "date" }, dataUpdatedAt: { type: ["string", "null"], format: "date-time" }, returnedCount: { type: "integer" } } } } } } } }
    ] },
    "/api/public/instrument-fundamentals": { type: "object", properties: { ok: { const: true }, source: { const: "OPERATING_DB_FUNDAMENTAL_SNAPSHOT" }, market: { type: "string" }, items: { type: "array", items: { type: "object", properties: { market: { type: "string" }, code: { type: "string" }, name: { type: ["string", "null"] }, price: {}, changeRate: {}, open: {}, high: {}, low: {}, volume: {}, tradingValue: {}, marketCap: {}, listedShares: {}, currency: { type: "string" }, source: { type: "string" }, observedAt: {}, fetchedAt: {} } } } } },
    "/api/public/instrument-fundamentals-coverage": { type: "object", required: ["ok", "source", "market", "freshnessHours", "checkedAt", "total", "byMarket"], properties: { ok: { const: true }, source: { const: "OPERATING_OFFICIAL_COMMON_STOCK_UNIVERSE" }, market: { type: "string", enum: ["KR", "US"] }, freshnessHours: { type: "integer" }, checkedAt: { type: "string", format: "date-time" }, total: { type: "object", additionalProperties: { type: "integer" } }, byMarket: { type: "array", items: { type: "object", required: ["market", "eligibleCount", "snapshotCount", "missingCount", "freshCount", "staleCount", "invalidMarketCapCount", "invalidListedSharesCount", "oldestFetchedAt", "latestFetchedAt"], properties: { market: { type: "string" }, eligibleCount: { type: "integer" }, snapshotCount: { type: "integer" }, missingCount: { type: "integer" }, freshCount: { type: "integer" }, staleCount: { type: "integer" }, invalidMarketCapCount: { type: "integer" }, invalidListedSharesCount: { type: "integer" }, oldestFetchedAt: { type: ["string", "null"], format: "date-time" }, latestFetchedAt: { type: ["string", "null"], format: "date-time" } } } } } },
    "/api/public/us-stock-metadata": {
      type: "object", required: ["ok", "schemaVersion", "asOf", "ticker", "identity", "company", "financials", "marketSnapshot", "dataQuality"],
      properties: {
        ok: { const: true }, schemaVersion: { const: "us-stock-metadata.v1" }, asOf: { type: "string", format: "date-time" }, ticker: { type: "string" },
        identity: { type: "object", required: ["market", "ticker", "exchangeName", "instrumentType", "isCommonStock", "classification"], properties: { market: { type: "string", enum: ["NAS", "NYS", "AMS"] }, ticker: { type: "string" }, realtimeSymbol: { type: ["string", "null"] }, name: { type: ["string", "null"] }, englishName: { type: ["string", "null"] }, exchangeName: { type: "string" }, currency: { type: ["string", "null"] }, countryCode: { type: ["string", "null"] }, industryCode: { type: ["string", "null"] }, instrumentType: { const: "COMMON_STOCK" }, securityType: { type: ["string", "null"] }, etpType: { type: ["string", "null"] }, isCommonStock: { const: true }, classification: { type: "object", additionalProperties: true } } },
        company: { type: "object", properties: { cik: { type: ["string", "null"] }, secName: { type: ["string", "null"] }, sic: { type: ["string", "null"] }, source: { type: ["string", "null"] }, sourceUpdatedAt: { type: ["string", "null"], format: "date-time" } } },
        financials: { type: ["object", "null"], description: "캐시된 SEC Company Facts의 최신 standard-tag 재무 지표. 항목별 원 taxonomy, concept, 단위, 기간, filing 정보를 포함합니다.", additionalProperties: true },
        marketSnapshot: { type: "object", properties: { price: { type: ["number", "null"] }, changeRate: { type: ["number", "null"] }, open: { type: ["number", "null"] }, high: { type: ["number", "null"] }, low: { type: ["number", "null"] }, volume: { type: ["number", "null"] }, tradingValue: { type: ["number", "null"] }, marketCap: { type: ["number", "null"] }, listedShares: { type: ["number", "null"] }, currency: { type: ["string", "null"] }, source: { type: ["string", "null"] }, observedAt: { type: ["string", "null"], format: "date-time" }, fetchedAt: { type: ["string", "null"], format: "date-time" } } },
        dataQuality: { type: "object", properties: { status: { type: "string", enum: ["COMPLETE", "PARTIAL"] }, missingGroups: { type: "array", items: { type: "string" } }, marketDataFreshness: { type: "string", enum: ["MISSING", "UNKNOWN", "FRESH", "STALE"] }, marketDataAgeSeconds: { type: ["integer", "null"] }, freshnessThresholdSeconds: { const: 86400 } } },
      },
    },
    "/api/public/market-impact-events": {
      type: "object",
      required: ["ok", "schemaVersion", "query", "asOf", "items", "nextCursor"],
      properties: {
        ok: { const: true },
        schemaVersion: { const: "market-impact-events.v1" },
        query: { type: "object", properties: { date: { type: ["string", "null"], format: "date" }, from: { type: ["string", "null"], format: "date" }, to: { type: ["string", "null"], format: "date" }, market: { type: ["string", "null"], enum: ["KR", "US", null] }, ticker: { type: ["string", "null"] }, status: { type: ["string", "null"], enum: ["REPORTED", "CONFIRMED_SCHEDULED", "ESTIMATED", "COMPLETED", "CANCELLED", null] }, eventType: { type: ["string", "null"] }, limit: { type: "integer" } } },
        asOf: { type: "string", format: "date-time" },
        nextCursor: { type: ["string", "null"], description: "다음 페이지가 없으면 null." },
        items: { type: "array", items: {
          type: "object",
          required: ["eventId", "eventDate", "market", "ticker", "eventType", "eventKey", "status", "direction", "impactHorizon", "title", "sourceUrl", "keyDates", "eventDetails"],
          properties: {
            eventId: { type: "string" }, eventDate: { type: "string", format: "date" }, market: { type: "string", enum: ["KR", "US"] }, ticker: { type: "string" }, companyName: { type: "string" }, eventType: { type: "string" }, eventKey: { type: "string" },
            status: { type: "string", enum: ["REPORTED", "CONFIRMED_SCHEDULED", "ESTIMATED", "COMPLETED", "CANCELLED"] }, direction: { type: "string", enum: ["POSITIVE", "NEGATIVE", "MIXED", "UNCERTAIN"] }, impactHorizon: { type: "string", enum: ["INTRADAY", "SHORT_TERM", "LONG_TERM", "UNKNOWN"] },
            title: { type: "string" }, summary: { type: "string" }, rationale: { type: "string" }, confidence: { type: "string", enum: ["HIGH", "MEDIUM", "LOW"] }, sourceType: { type: "string" }, sourceId: { type: "string" }, sourceUrl: { type: "string", format: "uri" },
            publishedAt: { type: ["string", "null"], format: "date-time" }, evidence: { type: "array", items: { type: "object", additionalProperties: true } }, risks: { type: "array", items: { type: "string" } }, limitations: { type: "array", items: { type: "string" } }, updatedAt: { type: "string", format: "date-time" },
            keyDates: { type: "array", items: { type: "object", required: ["date", "status", "description"], properties: { date: { type: "string" }, status: { type: "string", enum: ["REPORTED", "CONFIRMED_SCHEDULED", "ESTIMATED", "COMPLETED", "CANCELLED"] }, description: { type: "string" }, additionalProperties: true } } }, eventDetails: { type: "object", additionalProperties: true },
          },
        } },
      },
    },
    "/api/public/market-impact-events/guide": { type: "object", required: ["ok", "guideVersion", "schemaVersion", "updatedAt", "locale", "sourceOfTruth", "compatibility", "marketSeparation", "eventContract", "analysisWorkflow", "jsonSchema", "chatgptPromptTemplate"], properties: { ok: { const: true }, guideVersion: { type: "string", description: "안내 콘텐츠 semver." }, schemaVersion: { const: "market-impact-event-guide.v1" }, updatedAt: { type: "string", format: "date" }, locale: { const: "ko-KR" }, purpose: { type: "string" }, sourceOfTruth: { type: "object", additionalProperties: true }, compatibility: { type: "object", additionalProperties: true }, marketSeparation: { type: "object", required: ["KR", "US"], properties: { KR: { type: "object", additionalProperties: true }, US: { type: "object", additionalProperties: true } } }, eventContract: { type: "object", additionalProperties: true }, analysisWorkflow: { type: "array", items: { type: "object", required: ["id", "instruction"], properties: { id: { type: "string" }, instruction: { type: "string" } } } }, jsonSchema: { type: "object", description: "market-impact-events.v1 JSON Schema (Draft 2020-12).", additionalProperties: true }, chatgptPromptTemplate: { type: "string" } } },
    "/api/public/market-impact-event-occurrences": { type: "object", required: ["ok", "schemaVersion", "query", "asOf", "items", "nextCursor"], properties: { ok: { const: true }, schemaVersion: { const: "market-impact-event-occurrences.v1" }, query: { type: "object", additionalProperties: true }, asOf: { type: "string", format: "date-time" }, nextCursor: { type: ["string", "null"] }, items: { type: "array", items: { type: "object", required: ["eventId", "eventDate", "occurrenceDate", "ordinal", "keyDate", "market", "ticker", "eventType", "eventStatus"], additionalProperties: true, properties: { eventId: { type: "string" }, eventDate: { type: "string", format: "date" }, occurrenceDate: { type: "string", format: "date" }, ordinal: { type: "integer", minimum: 1 }, keyDate: { type: "object", required: ["date", "status", "description"], additionalProperties: true }, market: { type: "string", enum: ["KR", "US"] }, ticker: { type: "string" }, companyName: { type: ["string", "null"] }, eventType: { type: "string" }, eventStatus: { type: "string" }, sourceUrl: { type: "string", format: "uri" } } } } } },
    "/api/public/market-intelligence": { type: "object", properties: { ok: { const: true }, query: { type: "object" }, asOf: { type: "string", format: "date-time" }, instrument: { type: ["object", "null"], additionalProperties: true }, fundamental: { type: ["object", "null"], additionalProperties: true }, rssArticles: { type: "array", items: { type: "object", additionalProperties: true } }, bullishArticles: { type: "array", items: { type: "object", additionalProperties: true } }, secEvents: { type: "array", items: { type: "object", additionalProperties: true } } } },
    "/api/public/us-smallcap-shares": { type: "object", properties: { ok: { const: true }, source: { const: "SEC_COMPANY_FACTS_AND_STOCKMAN_DB" }, checkedAt: { type: "string", format: "date-time" }, criteria: { type: "object", additionalProperties: true }, filters: { type: "object", additionalProperties: true }, items: { type: "array", items: { type: "object", properties: { market: { type: "string" }, ticker: { type: "string" }, companyName: { type: ["string", "null"] }, currency: { const: "USD" }, marketCapUsd: {}, priceUsd: {}, fundamentalsFetchedAt: {}, sharesOutstanding: { type: ["object", "null"], additionalProperties: true }, facts: { type: "object", additionalProperties: true }, reviewedSharesOutstanding: { type: "object", additionalProperties: true }, secCompanyFacts: { type: "object", additionalProperties: true } } } }, pagination: { type: "object", properties: { returnedCount: { type: "integer" }, hasMore: { type: "boolean" }, nextCursor: { type: ["string", "null"] } } } } },
  };
  if (path === "/api/scan/us-obv-divergence") return {
    type: "object",
    required: ["ok", "schemaVersion", "algoVersion", "generatedAtUtc", "asOfEtDate", "scanStatus", "tradeEligibility", "universe", "parameters", "items", "pagination"],
    properties: {
      ok: { const: true }, schemaVersion: { const: "us-obv-divergence.v4" }, algoVersion: { const: "4.0.0" },
      generatedAtUtc: { type: "string", format: "date-time" }, asOfEtDate: { type: "string", format: "date" },
      market: { const: "US" }, securityClass: { const: "ACTIVE_COMMON_STOCK_FROM_STOCKMAN_OFFICIAL_MASTER" },
      marketCapLimitUsd: { const: 100000000 }, timeframe: { const: "D" },
      scanStatus: { type: "string", enum: ["COMPLETE", "PARTIAL"] }, tradeEligibility: { const: "WATCH_ONLY" },
      universe: { type: "object", additionalProperties: true }, parameters: { type: "object", additionalProperties: true },
      warnings: { type: "array", items: { type: "string" } }, filters: { type: "object", additionalProperties: true },
      pagination: { type: "object", required: ["page", "pageSize", "totalItems", "totalPages"], properties: { page: { type: "integer" }, pageSize: { type: "integer" }, totalItems: { type: "integer" }, totalPages: { type: "integer" } } },
      items: { type: "array", items: { type: "object", additionalProperties: true, required: ["ticker", "market", "candleDate", "candleMetadata", "signalType", "signalQuality"], properties: {
        ticker: { type: "string" }, market: { type: "string", enum: ["NAS", "NYS", "AMS"] }, name: { type: "string" },
        marketCapUsd: { type: ["number", "null"] }, marketCapObservedAtUtc: { type: ["string", "null"], format: "date-time" },
        candleDate: { type: "string", format: "date" }, close: { type: "number" },
        signalType: { type: "string", enum: ["TREND", "PIVOT", "BOTH"] }, signalQuality: { type: "string", enum: ["HIGH", "STANDARD", "REVIEW"] },
        price20dPct: { type: "number" }, obv20dAvgVolumeMultiple: { type: "number" },
        candleMetadata: { type: "array", items: { type: "object", required: ["candleDate", "dataUpdatedAtUtc"], properties: {
          candleDate: { type: "string", format: "date" }, dataUpdatedAtUtc: { type: ["string", "null"], format: "date-time" },
        } } },
      } } },
    },
  };
  if (path === "/api/disclosures") {
    const current = schemas[path];
    schemas[path] = {
      ...current,
      required: ["ok", "queryStatus", "sourceCoverage", "date", "displayTimezone", "queryWindow", "items", "total", "hasMore"],
      properties: {
        ...current.properties,
        queryStatus: { type: "string", enum: ["DB_QUERY_COMPLETE", "NO_MATCHING_STORED_ROWS"] },
        sourceCoverage: { type: "array", items: { type: "object", additionalProperties: true, properties: {
          source: { type: "string" }, sourceClass: { type: "string" }, configuredState: { type: "string" },
          latestAttempt: { type: ["object", "null"], properties: {
            runId: { type: "string" }, fetchState: { type: "string" }, persistState: { type: "string" },
            fetchedAt: { type: ["string", "null"], format: "date-time", description: "Source response fetch time from the feed adapter." },
            observedAt: { type: ["string", "null"], format: "date-time" }, itemCount: { type: ["integer", "null"] },
            rawItemCount: { type: ["integer", "null"] }, deduplicatedItemCount: { type: ["integer", "null"] },
            upsertAffectedRowCount: { type: ["integer", "null"] }, snapshotStored: { type: ["boolean", "null"] },
            pageCount: { type: ["integer", "null"] }, failureCode: { type: ["string", "null"] },
          } },
          lastSuccessfulPersistAt: { type: ["string", "null"], format: "date-time" }, rangeCoverage: { type: "string" },
        } } },
        displayTimezone: { const: "Asia/Seoul" },
        queryWindow: { type: "object", required: ["kind", "from", "to"], properties: {
          kind: { type: "string" }, from: { type: "string", format: "date-time" }, to: { type: "string", format: "date-time" }, endExclusive: { const: true },
        } },
        items: { type: "array", items: { type: "object", additionalProperties: true, properties: {
          ...current.properties.items.items.properties,
          sourceSnapshotId: { type: ["string", "null"] },
          fetchedAt: { type: ["string", "null"], format: "date-time", description: "Verified source response fetch time; null when no linked fetch snapshot exists." },
          filedAtPrecision: { type: "string", enum: ["DATE", "UNKNOWN"] },
          contentStatus: { type: "string", enum: ["FULL", "EXCERPT", "METADATA_ONLY"] },
        } } },
        sort: { const: "timestamp_precision_group_desc" }, sortTieBreak: { const: "source_externalId_asc" },
      },
    };
  }
  return schemas[path] ?? generic;
}

async function makeOpenApi(allRoutes) {
  const paths = {};
  const summaries = {
    "/api/automation-settings": "레거시 자동화 주기 설정(사용 중단)",
    "/api/dart": "현재 DART 피드 조회",
    "/api/dart/contract": "DART 접수번호의 계약 상세 조회",
    "/api/dart/history": "회사 공시 이력 조회",
    "/api/dart/ranking": "DART 점수순 상위 공시 조회",
    "/api/disclosures": "RSS·공시 통합 피드 조회",
    "/api/domestic-financial-export": "국내 보통주 재무 및 봉 데이터 내보내기",
    "/api/health": "공개 서비스 상태 확인",
    "/api/kis/intraday-mvp": "국내 장중 탐지 요약 조회",
    "/api/kis/investor-flow": "국내 종목 수급 데이터 조회",
    "/api/public/daily-candles": "운영 저장 일·주·월봉 조회",
    "/api/public/daily-export/kr": "국내 활성 보통주 티커·시가총액·최근 20일봉 gzip 다운로드",
    "/api/public/daily-export/us": "미국 활성 보통주 티커·시가총액·최근 20일봉 gzip 다운로드",
    "/api/public/instrument-fundamentals": "종목 기본정보 스냅샷 조회",
    "/api/public/price-detection/rules": "공용 국내·미국 가격 감지 조건 조회",
    "/api/public/instrument-fundamentals-coverage": "공식 보통주 기본정보 신선도·커버리지 집계",
    "/api/public/us-stock-metadata": "미국 보통주 티커 기본정보 조회",
    "/api/public/market-impact-events": "공시 기반 일별 주가 영향 이벤트 조회",
    "/api/public/market-impact-event-occurrences": "공시 이벤트의 개별 일정 발생일 조회",
    "/api/public/market-impact-events/guide": "공시 영향 이벤트 분석·JSON 갱신 가이드 조회",
    "/api/public/market-intelligence": "티커 통합 시장·공시 정보 조회",
    "/api/public/us-smallcap-shares": "미국 보통주 시총·발행주식 수 조회",
    "/api/scan/daytrade": "활성 보통주 중 완료 일봉 RVOL≥2 및 최신 완료 60분봉 종가≥EMA(10) 후보 조회. 일봉 EMA·양봉·OBV·ADL은 설명용 진단입니다. limit=1은 동기 조회하고 limit=2..100은 DB job 상태와 advisory lock을 사용하는 백그라운드 전체 검색으로 HTTP 202 SCANNING을 반환할 수 있습니다. 같은 URL을 반복 호출하면 완료 결과를 받습니다. KR 응답은 시총 스냅샷 coverage 진단을 포함합니다.",
    "/api/scan/intraday-rvol-ema10": "별칭: RVOL2 60분 EMA10 스캐너. 일봉 RVOL 2 이상이며 최신 완료 60분봉 종가가 EMA10 이상인 국내·미국 활성 보통주 후보 조회",
    "/api/scan/kr-accumulation": "국내 매집 후보 조회",
    "/api/scan/kr-bollinger-rebound-ema9-rvol-avg": "국내 EMA9·RVOL 볼린저 반등 후보",
    "/api/scan/kr-bollinger-rebound-rvol": "국내 RVOL 볼린저 반등 후보",
    "/api/scan/kr-ema9-rvol": "국내 EMA9·RVOL 후보",
    "/api/scan/kr-ema9-touch-rvol": "국내 EMA9 터치·RVOL 후보",
    "/api/scan/us-accumulation": "미국 매집 후보 조회",
    "/api/scan/us-daily-sideways-obv-adl": "미국 횡보 OBV·ADL 후보",
    "/api/scan/us-obv-divergence": "미국 보통주 일봉 OBV 강세 다이버전스 후보",
    "/api/stock/chart": "종목 OHLCV 차트·지표 조회",
    "/api/stock/kr/top-rising-chart": "국내 상승률 상위 종목 조회",
    "/api/stock/lookup": "종목 코드의 회사명 조회",
    "/api/stock/news": "티커 뉴스 조회",
    "/api/stock/us/ams-scout": "미국 AMEX Scout 후보 조회",
    "/api/stock/us/dmi": "미국 DMI 후보 조회",
    "/api/stock/us/macd": "미국 MACD 후보 조회",
    "/api/stock/us/mfi-oversold": "미국 MFI 과매도 후보 조회",
    "/api/stock/us/news": "미국 티커 뉴스 조회",
    "/api/stock/us/news-radar": "미국 뉴스 촉매 후보 조회",
    "/api/stock/us/top-rising": "KIS 미국 상승률 순위 조회",
    "/api/stock/us/top-rising-chart": "미국 상승률 상위 종목 조회",
  };
  for (const route of allRoutes) {
    if (!route.methods.includes("GET") || !["public-read-candidate", "public-kis-data"].includes(route.access)) continue;
    const source = route.source;
    const summary = summaries[route.path] ?? titleFromPath(route.path);
    const pathItem = paths[route.path] ?? {};
    pathItem.get = {
      tags: [route.path.split("/")[2] ?? "general"],
      operationId: `get${route.path.replace(/^\/api\//, "").split(/[\/{}-]/).filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")}`,
      summary,
      description: route.access === "public-kis-data"
        ? "인증 없이 호출할 수 있는 KIS 공개 시세·시장 데이터 GET입니다. 서버가 보유한 KIS 자격증명으로 공급자 데이터를 조회하며, 응답 데이터와 요청 시각을 내부 진단용 신호 스냅샷에 기록할 수 있습니다. KIS 자격증명이나 사용자 계정 데이터는 응답하지 않습니다."
        : route.path === "/api/public/us-stock-metadata"
        ? "인증 없는 읽기 전용 티커 조회입니다. 공식 활성 COMMON_STOCK 마스터에서 ticker를 검증하고 회사 식별정보, 캐시된 SEC Company Facts, 저장된 시세 스냅샷과 freshness를 반환합니다. 요청 중 외부 시세 조회나 DB 쓰기는 하지 않습니다."
        : route.path.startsWith("/api/public/daily-export/")
          ? "인증 없이 호출하는 국내 또는 미국 활성 COMMON_STOCK gzip 파일 다운로드입니다. 매 요청마다 운영 DB의 최신 캐시를 조회하고 gzip level 9로 새 .json.gz를 생성하며 응답 캐시를 사용하지 않습니다. JSON은 ticker, marketCap, daily 세 필드로 구성되고 종목별 일봉은 최대 20개입니다."
        : `${route.path === "/api/automation-settings" ? "Deprecated: 응답 헤더 Deprecation=true이며 관리자 feature-module 설정으로 대체되었습니다. " : ""}인증 없이 호출할 수 있는 읽기 전용 GET endpoint. Query field와 검증 규칙은 ${source}의 현재 구현을 기준으로 합니다. 프로젝트별 응답 DTO는 수집원·데이터 가용성에 따라 달라질 수 있습니다.`,
      parameters: queryParameters(await readFile(join(root, source), "utf8"), route.path),
      security: [],
      responses: {
        "200": route.path.startsWith("/api/public/daily-export/")
          ? { description: "다운로드 가능한 gzip 압축 JSON 파일. 압축 해제 후 각 종목 항목에는 ticker, marketCap, daily만 포함됩니다.", content: { "application/gzip": { schema: { type: "string", format: "binary" } } } }
          : { description: route.path === "/api/public/us-stock-metadata" ? "종목 식별·보통주 분류·회사 연결·저장 시세 스냅샷 및 데이터 신선도 반환." : "요청 성공. 일부 endpoint는 route별 응답 schema를 제공하며, 전체 DTO는 현재 구현을 기준으로 합니다.", ...(route.path === "/api/public/daily-candles" ? { headers: { "Server-Timing": { schema: { type: "string", example: "pool;dur=1.23, db;dur=12.34, app;dur=18.56" }, description: "pool 연결 대기, client query 왕복, 전체 서버 처리 시간(밀리초). db는 PostgreSQL 내부 실행시간 단독값이 아니다." } } } : {}), content: { "application/json": { schema: responseSchema(route.path) }, ...(route.path === "/api/public/daily-candles" ? { "application/gzip": { schema: { type: "string", format: "binary" }, description: "format=gzip일 때 UTF-8 JSON gzip 파일." } } : {}) } },
        ...(route.path === "/api/scan/daytrade" ? { "202": { description: "limit 2~100 전체 후보 스캔이 백그라운드에서 진행 중입니다. Retry-After 후 같은 URL을 다시 호출하세요.", headers: { "Retry-After": { schema: { type: "integer" }, description: "권장 재조회 대기 초." } }, content: { "application/json": { schema: { type: "object", required: ["status", "market", "scanId", "retryAfterSeconds", "results"], properties: { ok: { type: "boolean", const: false }, status: { type: "string", const: "SCANNING" }, market: { type: "string", enum: ["KR", "US"] }, mode: { type: "string", const: "scalp" }, requestedResultLimit: { type: "integer", minimum: 2, maximum: 100 }, scanId: { type: "string", format: "uuid" }, scanStartedAt: { type: "string", format: "date-time" }, retryAfterSeconds: { type: "integer" }, results: { type: "array", maxItems: 0 } }, additionalProperties: true } } } } } : {}),
        "400": { description: "입력값 검증 실패(해당 endpoint에 한함)." },
        "429": { description: "요청 제한 초과(해당 endpoint에 한함)." },
        "500": { description: "서버 내부 오류." },
        "502": { description: "상위 데이터 제공자 오류(해당 endpoint에 한함)." },
        "503": { description: "서비스 또는 데이터 저장소를 사용할 수 없음." },
        ...(route.path === "/api/public/us-stock-metadata" ? {
          "404": { description: "미국 종목 마스터에서 ticker를 찾을 수 없음." },
          "409": { description: "ticker가 복수 거래소 종목과 일치함." },
          "422": { description: "활성 COMMON_STOCK이 아니거나 비보통주 분류가 확인됨." },
        } : {}),
      },
      "x-code-path": source,
      "x-access-classification": route.access,
      ...(route.path === "/api/automation-settings" ? { deprecated: true } : {}),
    };
    paths[route.path] = pathItem;
  }
  const ruleSchema = {
    type: "object", required: ["market", "exchange", "code", "ruleType", "threshold"],
    properties: {
      market: { type: "string", enum: ["KR", "US"] },
      exchange: { type: "string", enum: ["KOSPI", "KOSDAQ", "NAS", "NYS", "AMS"] },
      code: { type: "string", description: "국내 6자리 코드 또는 미국 ticker." },
      ruleType: { type: "string", enum: ["PRICE_ABOVE", "PRICE_BELOW", "CROSS_ABOVE", "CROSS_BELOW", "CHANGE_RATE_ABOVE", "CHANGE_RATE_BELOW"] },
      threshold: { type: "number", description: "가격은 0 초과 1조 이하, 등락률은 -99.99~10000." },
      enabled: { type: "boolean", default: true },
    },
  };
  for (const route of allRoutes.filter((item) => item.access === "public-price-rule-write" || item.access === "public-action")) {
    const pathItem = paths[route.path] ?? {};
    for (const method of route.methods) {
      const isRule = route.access === "public-price-rule-write";
      const lower = method.toLowerCase();
      const id = method + route.path.replace(/[^a-zA-Z0-9]/g, "_");
      pathItem[lower] = {
        tags: [isRule ? "price-detection" : "daily-cache"],
        operationId: id,
        summary: isRule ? ({ POST: "가격 감지 조건 생성", PUT: "가격 감지 조건 수정", PATCH: "가격 감지 조건 수정", DELETE: "가격 감지 조건 삭제" })[method] : "일봉 캐시 갱신 요청",
        description: isRule ? "호출자 인증 없이 사용합니다. Origin은 요청 URL과 동일해야 합니다. 요청 제한이 적용됩니다. PUT과 PATCH는 동일하게 전체 조건을 입력합니다." : "호출자 인증 없이 갱신을 요청합니다. 시장별 최소 1시간 간격과 분산 잠금 및 운영 설정이 적용됩니다.",
        security: [],
        ...(route.path.includes("{id}") ? { parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^\\d{1,18}$" } }] } : {}),
        ...(isRule && method !== "DELETE" ? { requestBody: { required: true, content: { "application/json": { schema: ruleSchema } } } } : {}),
        responses: isRule ? {
          [method === "POST" ? "201" : "200"]: { description: "처리 성공" },
          "400": { description: "잘못된 입력" }, "403": { description: "Origin 불일치 또는 누락" },
          "404": { description: "조건 없음" }, "409": { description: "중복 또는 조건 수 제한" },
          "413": { description: "요청 본문 크기 초과" }, "422": { description: "적격 종목 아님" },
          "429": { description: "요청 제한 초과" }, "503": { description: "저장소 사용 불가" },
        } : { "202": { description: "갱신 요청 접수" }, "429": { description: "요청 간격 제한" }, "503": { description: "갱신 사용 불가" } },
        "x-code-path": route.source,
        "x-access-classification": route.access,
      };
    }
    paths[route.path] = pathItem;
  }
  return {
    openapi: "3.1.1",
    info: {
      title: "StockMan Public API",
      version: "1.0.0",
      description: "외부 무인증 조회 및 명시된 작업 API 명세입니다. KIS 공개 시세 GET은 내부 신호 snapshot을 기록할 수 있습니다. 관리자·진단·cron·사용자 세션·승인키 발급 API는 제외했습니다. 일봉 캐시 갱신과 공용 가격 조건 쓰기는 별도 작업으로 표시합니다.",
      contact: { name: "StockMan API Documentation", url: "/api-reference.md" },
    },
    servers: [{ url: "/", description: "현재 배포 host 기준 상대 경로" }],
    security: [],
    tags: [...new Set(Object.keys(paths).map((path) => path.split("/")[2] ?? "general"))].sort().map((name) => ({ name })),
    paths,
    externalDocs: { description: "상세 호출 매뉴얼 및 전체 권한별 route 인벤토리", url: "/api-reference.md" },
  };
}

const routes = [];
const routePolicyFailures = [];
for (const file of await routeFiles(apiRoot)) {
  const source = await readFile(file, "utf8");
  const methods = [...source.matchAll(methodsPattern)].map((match) => match[1] ?? match[2]);
  if (!methods.length) continue;
  const path = apiPath(file);
  const access = accessFor(path, source, methods);
  if (methods.includes("GET") && ["public-read-candidate", "public-kis-data"].includes(access) && requestAuthenticationPattern.test(source)) {
    routePolicyFailures.push(`Externally readable GET must not inspect caller authentication: ${path}`);
  }
  if (publicKisDataPaths.has(path) && (!methods.includes("GET") || requestAuthenticationPattern.test(source) || /issueKisRealtimeApprovalKey/.test(source))) {
    routePolicyFailures.push(`Public KIS data route must be unauthenticated GET data without realtime approval issuance: ${path}`);
  }
  if (methods.includes("GET") && access === "service-bearer") {
    routePolicyFailures.push(`Externally readable GET must not require bearer authentication: ${path}`);
  }
  routes.push({
    path,
    methods: [...new Set(methods)].sort(),
    access,
    source: relative(root, file).split(sep).join("/"),
  });
}
routes.sort((a, b) => a.path.localeCompare(b.path, "en"));

for (const [path, expectedMethods] of publicPriceRuleWritePaths) {
  const route = routes.find((item) => item.path === path);
  if (!route || JSON.stringify(route.methods) !== JSON.stringify(expectedMethods) || route.access !== "public-price-rule-write") {
    routePolicyFailures.push(`Public price-rule write exception must remain narrowly scoped: ${path}`);
    continue;
  }
  const source = await readFile(join(root, route.source), "utf8");
  for (const required of ["hasSameOrigin", "consumePriceDetectionPublicLimit", "readBoundedJson", "parsePriceRuleInput"]) {
    if (!source.includes(required)) routePolicyFailures.push(`Public price-rule write must retain ${required}: ${path}`);
  }
  if (requestAuthenticationPattern.test(source)) routePolicyFailures.push(`Public price-rule write must not inspect account authentication: ${path}`);
}


for (const path of publicDailyCacheActionPaths) {
  const route = routes.find((item) => item.path === path);
  if (!route) {
    routePolicyFailures.push(`Required public daily-cache action is missing: ${path}`);
    continue;
  }
  if (JSON.stringify(route.methods) !== JSON.stringify(["POST"]) || route.access !== "public-action") {
    routePolicyFailures.push(`Public daily-cache action must expose only unauthenticated POST: ${path}`);
  }
  const source = `${await readFile(join(root, route.source), "utf8")}\n${await readFile(join(root, publicDailyCacheActionHelper), "utf8")}`;
  if (requestAuthenticationPattern.test(source)) {
    routePolicyFailures.push(`Public daily-cache action must not inspect caller authentication: ${path}`);
  }
  if (!source.includes("acquireAutomationLock") || !source.includes("loadLatestExecutedAutomationRun") || !source.includes("PUBLIC_REFRESH_MIN_INTERVAL_SECONDS = 3_600")) {
    routePolicyFailures.push(`Public daily-cache action must preserve the distributed lock and minimum cooldown: ${path}`);
  }
  if (!source.includes("after(async") || !source.includes("lease.release()") || !source.includes("maxDuration = 5_400")) {
    routePolicyFailures.push(`Public daily-cache action must return before its bounded background refresh and release its lock: ${path}`);
  }
}

for (const sourcePath of publicDailyCacheCronPaths) {
  const source = await readFile(join(root, sourcePath), "utf8");
  if (!source.includes("acquireAutomationLock") || !source.includes("public-daily-cache-refresh:")) {
    routePolicyFailures.push(`Scheduled and public daily-cache requests must share the same market lock: ${sourcePath}`);
  }
}

const mode = process.argv[2] ?? "check";
if (routePolicyFailures.length) {
  console.error(routePolicyFailures.join("\n"));
  process.exit(1);
}
if (mode === "write") {
  await mkdir(join(root, "docs", "api"), { recursive: true });
  await mkdir(join(root, "public"), { recursive: true });
  const openApiOutput = await makeOpenApi(routes);
  for (const [path, content] of [
    [inventoryPath, `${JSON.stringify({ generatedFrom: "app/api/**/route.ts", routes }, null, 2)}\n`],
    [openApiPath, `${JSON.stringify(openApiOutput, null, 2)}\n`],
  ]) {
    let current = null;
    try { current = await readFile(path, "utf8"); } catch {}
    if (current !== content) {
      const temporaryPath = `${path}.tmp`;
      await writeFile(temporaryPath, content, "utf8");
      await (await import("node:fs/promises")).rename(temporaryPath, path);
    }
  }
  console.log(`Wrote ${routes.length} API routes and ${Object.keys(openApiOutput.paths).length} public GET operations.`);
  process.exit(0);
}

const failures = [...routePolicyFailures];
let inventory;
let openApi;
try {
  inventory = JSON.parse(await readFile(inventoryPath, "utf8"));
  openApi = JSON.parse(await readFile(openApiPath, "utf8"));
} catch (error) {
  console.error(`API contract files are missing or invalid: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

const normalize = (items) => JSON.stringify(items.map(({ path, methods, access, source }) => ({ path, methods, access, source })));
if (normalize(inventory.routes ?? []) !== normalize(routes)) failures.push("route-inventory.json is out of date; run `node scripts/api-surface.mjs write` and review the permission classifications.");
if (!String(openApi.openapi ?? "").startsWith("3.1.")) failures.push("OpenAPI document must use OpenAPI 3.1.");
if (!openApi.info?.title || !openApi.info?.version || !openApi.paths || typeof openApi.paths !== "object") failures.push("OpenAPI document is missing required info or paths fields.");

const routeByPath = new Map(routes.map((route) => [route.path, route]));
for (const [path, pathItem] of Object.entries(openApi.paths ?? {})) {
  const route = routeByPath.get(path);
  if (!route) {
    failures.push(`OpenAPI path has no matching route: ${path}`);
    continue;
  }
  for (const method of Object.keys(pathItem ?? {}).filter((key) => /^[a-z]+$/.test(key))) {
    const upperMethod = method.toUpperCase();
    if (!route.methods.includes(upperMethod)) failures.push(`OpenAPI method ${upperMethod} is not implemented by ${path}`);
    if (upperMethod !== "GET" && !["public-price-rule-write", "public-action"].includes(route.access)) failures.push(`Restricted write operation: ${upperMethod} ${path}`);
    if (!["public-read-candidate", "public-kis-data", "public-price-rule-write", "public-action"].includes(route.access)) failures.push(`OpenAPI exposes a restricted route (${route.access}): ${upperMethod} ${path}`);
    if (upperMethod === "GET" && Array.isArray(pathItem.security) && pathItem.security.length > 0) failures.push(`External read-only GET must not declare authentication: ${path}`);
  }
}
const expectedPublicPaths = routes.filter((route) => route.methods.includes("GET") && ["public-read-candidate", "public-kis-data"].includes(route.access)).map((route) => route.path).sort();
const documentedPaths = Object.keys(openApi.paths ?? {}).filter((path) => Object.hasOwn(openApi.paths[path], "get")).sort();
if (JSON.stringify(expectedPublicPaths) !== JSON.stringify(documentedPaths)) failures.push("OpenAPI public GET paths do not match the current route inventory; regenerate and review access classifications.");
const expectedOpenApi = await makeOpenApi(routes);
if (JSON.stringify(expectedOpenApi) !== JSON.stringify(openApi)) failures.push("openapi.json is out of date or manually diverges from generated route parameters/access metadata; run `node scripts/api-surface.mjs write` and review the result.");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`API surface OK (${routes.length} route files; ${Object.keys(openApi.paths).length} externally documented public GET paths).`);
