import openApi from "../public/openapi.json";
import { categoryFor, searchOperations, type SearchOperation } from "../lib/api-manual-index";

const operations: SearchOperation[] = Object.entries(openApi.paths).flatMap(([path, item]) =>
  Object.entries(item).map(([method, raw]) => {
    const op = raw as { operationId: string; summary?: string; description?: string; tags?: string[]; "x-code-path"?: string };
    return { id: op.operationId, path, method: method.toUpperCase(), category: categoryFor(path), tags: op.tags ?? [], summary: op.summary ?? path, description: op.description ?? "", sourcePath: op["x-code-path"] ?? null };
  }));

// Each target is an independently selected route for the stated intent.
const cases: Array<[string, string]> = [
  ["일봉", "/api/public/daily-candles"],
  ["종목명", "/api/stock/lookup"],
  ["헬스", "/api/health"],
  ["재무비율", "/api/kis/financial-ratios"],
  ["가격 감지", "/api/public/price-detection/rules"],
  ["이동평균", "/api/scan/kr-ema9-rvol"],
  ["뉴스", "/api/stock/us/news-radar"],
  ["시가총액", "/api/public/us-stock-metadata"],
  ["공시", "/api/disclosures"],
  ["시장 영향 이벤트", "/api/public/market-impact-events"],
  ["intraday-rvol-ema10", "/api/scan/intraday-rvol-ema10"],
  ["종목명 조회", "/api/stock/lookup"],
];
const categories: Record<string, string> = { "disclosure-news": "뉴스·공시", "market-data": "시세·종목 데이터", screeners: "스캐너·지표", "market-events": "시장 영향 이벤트", system: "서비스 상태·설정" };
function baseline(q: string) {
  const query = q.toLocaleLowerCase("ko-KR");
  return [...operations].sort((a,b) => a.path.localeCompare(b.path,"en")).filter(o =>
    [o.path,o.summary,o.description,o.sourcePath,o.category,categories[o.category],...o.tags].join(" ").toLocaleLowerCase("ko-KR").includes(query));
}
function measure(search: (q: string) => SearchOperation[]) {
  const ranks = cases.map(([q, target]) => search(q).findIndex(o => o.path === target && o.method === "GET") + 1);
  return { top1: ranks.filter(r => r === 1).length, top5: ranks.filter(r => r > 0 && r <= 5).length, total: cases.length, ranks };
}
const before = measure(baseline);
const after = measure(q => searchOperations(operations, q));
const ids = operations.map(o => o.id);
const successSchemas = Object.values(openApi.paths).flatMap(item => Object.values(item)).map(op => {
  const responses = (op as { responses?: Record<string, {content?: Record<string, {schema?: { type?: string; properties?: object; oneOf?: unknown[]; items?: object }}> }> }).responses;
  return Object.values(responses ?? {}).flatMap(r => Object.values(r.content ?? {}).map(c => c.schema));
});
console.log(JSON.stringify({ before, after, operations: ids.length, duplicateIds: ids.length - new Set(ids).size, genericSchemas: successSchemas.flat().filter(s => s?.type === "object" && !s.properties && !s.oneOf).length }, null, 2));
if (after.top5 < before.top5 || after.top1 < before.top1 || new Set(ids).size !== ids.length) process.exitCode = 1;
