import { createHash } from "node:crypto";

export type SearchOperation = {
  id: string;
  path: string;
  method: string;
  category: string;
  tags: string[];
  summary: string;
  description: string;
  sourcePath: string | null;
};

// Domain terms supplement the generated route summaries.
const vocabulary: Array<{ terms: string[]; paths: RegExp }> = [
  { terms: ["캔들", "봉", "일봉", "주봉", "월봉", "candle", "ohlcv"], paths: /daily-candles|stock\/chart|export\/|daily-export/ },
  { terms: ["이동평균", "ema", "지수이동평균"], paths: /ema|moving-average/ },
  { terms: ["공시", "filing", "disclosure"], paths: /disclosures|\/dart|\/sec|market-impact/ },
  { terms: ["뉴스", "news", "rss"], paths: /news|rss/ },
  { terms: ["시가총액", "market cap", "marketcap"], paths: /market-cap|smallcap|fundamentals|stock-metadata/ },
  { terms: ["재무", "financial", "재무비율"], paths: /financial-ratios|financial-export|fundamentals/ },
  { terms: ["거래대금", "trade value"], paths: /trade-value|trade-pbmn/ },
  { terms: ["가격 감지", "가격감지", "price detection"], paths: /price-detection/ },
  { terms: ["종목명", "ticker name"], paths: /stock\/lookup/ },
  { terms: ["상태", "health", "헬스"], paths: /\/health$/ },
];

const primaryRoutes: Array<{ terms: string[]; path: string }> = [
  { terms: ["일봉", "daily candles", "저장 봉", "캔들"], path: "/api/public/daily-candles" },
  { terms: ["종목명", "종목명 조회", "ticker name"], path: "/api/stock/lookup" },
  { terms: ["헬스", "health", "서비스 상태"], path: "/api/health" },
  { terms: ["재무비율", "financial ratios"], path: "/api/kis/financial-ratios" },
  { terms: ["가격 감지", "가격감지", "price detection"], path: "/api/public/price-detection/rules" },
  { terms: ["시가총액", "market cap"], path: "/api/public/us-stock-metadata" },
  { terms: ["공시", "disclosures"], path: "/api/disclosures" },
  { terms: ["시장 영향 이벤트"], path: "/api/public/market-impact-events" },
];

export function indexVersion(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function normalize(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR").trim();
}

export function searchOperations<T extends SearchOperation>(operations: T[], query: string): T[] {
  const q = normalize(query);
  if (!q) return [...operations].sort(compareOperations);
  const tokens = q.split(/[\s/_.-]+/u).filter(Boolean);
  const expansions = vocabulary.filter(({ terms }) => terms.some((term) => q.includes(term)));
  return operations.map((operation) => {
    const path = normalize(operation.path);
    const id = normalize(operation.id);
    const summary = normalize(operation.summary);
    const tags = normalize(operation.tags.join(" "));
    const text = normalize([operation.description, operation.sourcePath ?? "", operation.category].join(" "));
    let score = path === q || id === q ? 1000 : 0;
    if (primaryRoutes.some(({ terms, path: target }) => target === operation.path && terms.includes(q)) && operation.method === "GET") score += 150;
    if (path.includes(q)) score += 100;
    if (id.includes(q)) score += 80;
    if (summary.includes(q)) score += 60;
    if (tags.includes(q)) score += 30;
    for (const token of tokens) {
      if (path.includes(token)) score += 12;
      else if (id.includes(token)) score += 10;
      else if (summary.includes(token)) score += 8;
      else if (tags.includes(token)) score += 4;
      else if (text.includes(token)) score += 1;
    }
    if (expansions.some(({ paths }) => paths.test(path))) score += 15;
    return { operation, score };
  }).filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || compareOperations(a.operation, b.operation))
    .map(({ operation }) => operation);
}

function compareOperations(a: SearchOperation, b: SearchOperation) {
  return a.path.localeCompare(b.path, "en") || a.method.localeCompare(b.method, "en");
}

export function categoryFor(path: string) {
  if (/^\/api\/(health|collection-status|public\/api-manual|public\/document-catalog)(\/|$)/.test(path)) return "system";
  if (path.startsWith("/api/scan/") || /^\/api\/stock\/us\/(?:ams-scout|dmi|macd|mfi-oversold)$/.test(path)) return "screeners";
  if (path.includes("market-impact-events") || path.includes("market-impact-event-occurrences") || path === "/api/public/market-intelligence") return "market-events";
  if (/\/(?:dart|sec|disclosures|rss)(?:\/|$)/.test(path) || /\/news(?:-radar)?$/.test(path)) return "disclosure-news";
  return "market-data";
}
