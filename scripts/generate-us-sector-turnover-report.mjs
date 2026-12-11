import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Map();
for (const arg of process.argv.slice(2)) {
  const match = arg.match(/^--(days)=(\d+)$/);
  if (!match || args.has(match[1])) throw new Error('지원 옵션은 --days=정수 입니다.');
  args.set(match[1], match[2]);
}
const days = Number(args.get('days') ?? 30);
if (days < 1 || days > 120) throw new Error('--days 범위는 1~120 입니다.');
const envText = await readFile(path.join(root, '.env.local'), 'utf8');
const env = new Map();
for (const line of envText.replace(/^\uFEFF/, '').split(/\r?\n/)) {
  const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!m) continue;
  let value = m[2];
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  env.set(m[1], value);
}
const base = (env.get('DAILY_CACHE_API_URL') || env.get('PUBLIC_BASE_URL') || env.get('RSS_BULLISH_REPORT_API_BASE_URL') || '').trim();
let endpoint;
try {
  const url = new URL('/api/public/daily-candles', base);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error();
  endpoint = url;
} catch { throw new Error('운영 API 주소 설정이 유효하지 않습니다.'); }
const markets = ['NAS', 'NYS', 'AMS'];
async function get(params, label) {
  const url = new URL(endpoint);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { accept: 'application/json' } }); }
  catch (error) { throw new Error(`${label}: 네트워크 오류 (${error.name})`); }
  if (!response.ok) throw new Error(`${label}: HTTP ${response.status}`);
  const body = await response.json();
  if (body?.ok !== true) throw new Error(`${label}: 운영 API 오류`);
  return body;
}

const universe = [];
const totals = {};
for (const market of markets) {
  let offset = 0, total = null;
  do {
    const body = await get({ market, universe: 'true', offset, pageSize: 100 }, `${market} universe ${offset}`);
    if (body.source !== 'OPERATING_OFFICIAL_UNIVERSE' || body.market !== market || !Array.isArray(body.items) || !body.page) throw new Error(`${market}: 공식 유니버스 응답 형식 오류`);
    if (total !== null && total !== Number(body.page.total)) throw new Error(`${market}: 유니버스 총계가 조회 중 변경됨`);
    total = Number(body.page.total);
    if (body.items.some(x => x.market !== market || !x.code || !x.name)) throw new Error(`${market}: 유니버스 항목 오류`);
    universe.push(...body.items);
    const next = body.page.nextOffset;
    if (next === null) break;
    if (!Number.isInteger(next) || next <= offset || next !== offset + body.items.length) throw new Error(`${market}: 유니버스 페이지 진행 오류`);
    offset = next;
  } while (true);
  if (!total || universe.filter(x => x.market === market).length !== total) throw new Error(`${market}: 유니버스 총계와 수신 수 불일치`);
  totals[market] = total;
}
const seen = new Set();
for (const item of universe) { const k = `${item.market}:${item.code}`; if (seen.has(k)) throw new Error(`중복 보통주: ${k}`); seen.add(k); }

const latestDateByMarket = {};
const missingCandles = [];
const sourceCounts = { operatingTradingValue: 0, closeTimesVolume: 0 };
const candles = [];
for (const market of markets) {
  const items = universe.filter(x => x.market === market);
  for (let offset = 0; offset < items.length; offset += 20) {
    const batch = items.slice(offset, offset + 20);
    const body = await get({ market, codes: batch.map(x => x.code).join(','), timeframe: 'D', limit: days }, `${market} daily ${offset}`);
    if (body.source !== 'OPERATING_DB_CACHE' || body.market !== market || body.timeframe !== 'D' || !Array.isArray(body.items)) throw new Error(`${market}: 일봉 envelope 오류`);
    const byCode = new Map();
    for (const item of body.items) {
      if (item.market !== market || byCode.has(item.code) || !batch.some(x => x.code === item.code) || !Array.isArray(item.candles)) throw new Error(`${market}: 일봉 응답 범위/중복 오류`);
      byCode.set(item.code, item);
    }
    for (const instrument of batch) {
      const response = byCode.get(instrument.code);
      if (!response) { missingCandles.push({ market, code: instrument.code, name: instrument.name, reason: 'NO_DAILY_CANDLE_ITEM' }); continue; }
      if (response.name !== instrument.name) throw new Error(`${market}:${instrument.code} 종목 마스터/일봉 응답 불일치`);
      for (const c of response.candles) {
        const date = String(c.date ?? '');
        const nums = [c.open, c.high, c.low, c.close, c.volume, c.tradingValue].map(Number);
        if (!/^\d{8}$/.test(date) || !nums.every(Number.isFinite) || Math.min(...nums.slice(0, 4)) <= 0 || nums[4] < 0 || nums[1] < Math.max(nums[0], nums[2], nums[3]) || nums[2] > Math.min(nums[0], nums[1], nums[3])) throw new Error(`${market}:${instrument.code} ${date} 일봉 품질 오류`);
        let value = nums[5];
        const original = Number(c.tradingValue);
        const estimated = !Number.isFinite(original) || original <= 0;
        if (estimated) value = nums[3] * nums[4];
        sourceCounts[estimated ? 'closeTimesVolume' : 'operatingTradingValue']++;
        candles.push({ market, code: instrument.code, name: instrument.name, date, open: nums[0], high: nums[1], low: nums[2], close: nums[3], volume: nums[4], tradingValue: value, estimated, fetchedAt: c.fetchedAt ?? response.metadata?.dataUpdatedAt ?? null });
        latestDateByMarket[market] = !latestDateByMarket[market] || date > latestDateByMarket[market] ? date : latestDateByMarket[market];
      }
    }
    if (offset % 400 === 0) console.log(JSON.stringify({ market, processed: Math.min(offset + batch.length, items.length), total: items.length, candleRows: candles.length }));
  }
}
if (Object.values(latestDateByMarket).some(x => x !== latestDateByMarket.NAS)) throw new Error(`시장별 최신 거래일 불일치: ${JSON.stringify(latestDateByMarket)}`);
const latestDate = latestDateByMarket.NAS;
const dates = [...new Set(candles.map(x => x.date))].sort();
const includedDates = dates.slice(-days);
const included = candles.filter(x => includedDates.includes(x.date));
const metadataByKey = new Map();
let metadataMissing = 0;
for (const item of universe) {
  const url = new URL('/api/public/us-stock-metadata', endpoint);
  url.searchParams.set('ticker', item.code);
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { accept: 'application/json' } }); }
  catch { metadataMissing++; continue; }
  if (!response.ok) { metadataMissing++; continue; }
  const body = await response.json();
  if (body?.ok !== true || body.ticker !== item.code || body.identity?.market !== item.market || body.identity?.isCommonStock !== true || body.identity?.instrumentType !== 'COMMON_STOCK') { metadataMissing++; continue; }
  const source = body.company?.sic ? 'SEC SIC' : body.identity?.industryCode ? 'KIS ICOD' : '미분류';
  const code = source === 'SEC SIC' ? String(body.company.sic) : source === 'KIS ICOD' ? String(body.identity.industryCode) : '000';
  metadataByKey.set(`${item.market}:${item.code}`, { source, code, sector: source === 'SEC SIC' ? `SEC SIC ${code}` : source === 'KIS ICOD' ? `KIS ICOD ${code}` : '미분류' });
  if (metadataByKey.size % 500 === 0) console.log(JSON.stringify({ metadataProcessed: metadataByKey.size, total: universe.length, metadataMissing }));
}
const groups = new Map();
for (const c of included) {
  const classification = metadataByKey.get(`${c.market}:${c.code}`) ?? { source: '메타데이터 조회 실패', code: 'UNKNOWN', sector: '분류 조회 실패' };
  const source = classification.source;
  const code = classification.code;
  const key = `${source}:${code}`;
  let g = groups.get(key);
  if (!g) groups.set(key, g = { source, code, label: classification.sector, dates: new Map(), stocks: new Map(), turnover: 0, estimated: 0 });
  g.turnover += c.tradingValue;
  if (c.estimated) g.estimated += c.tradingValue;
  g.dates.set(c.date, (g.dates.get(c.date) ?? 0) + c.tradingValue);
  const stock = g.stocks.get(c.code) ?? { code: c.code, name: c.name, turnover: 0, estimated: 0 };
  stock.turnover += c.tradingValue;
  if (c.estimated) stock.estimated += c.tradingValue;
  g.stocks.set(c.code, stock);
}const fmtDate = s => `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}`;
const fmtMoney = n => '$' + new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n);
const report = {
  retrievedAt: new Date().toISOString(), endpoint: `${endpoint.origin}/api/public/daily-candles`,
  scope: '공식 활성 COMMON_STOCK; 미국 NAS/NYS/AMS; 일봉', markets: totals,
  latestDate, requestedCalendarWindowDays: days, availableTradingDates: includedDates,
  missingCandles, missingDailyCandleCount: new Set(missingCandles.map(x => `${x.market}:${x.code}`)).size, instrumentCount: universe.length, instrumentWithCandlesCount: new Set(included.map(x => `${x.market}:${x.code}`)).size,
  candleRowCount: included.length, sourceCounts, latestDateCoverage: Object.fromEntries(markets.map(m => [m, new Set(included.filter(x => x.market === m && x.date === latestDate).map(x => x.code)).size])),
  classification: '운영 공개 US stock metadata API의 SEC SIC 우선, 없으면 KIS ICOD. 분류 체계 간 코드는 별도 그룹 유지.', metadataMissing, groups: [...groups.values()].map(g => ({ ...g, dates: [...g.dates.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date,turnover]) => ({ date, turnover })), stocks: [...g.stocks.values()].sort((a,b) => b.turnover-a.turnover).slice(0,30) }))
};
const totalByDate = new Map(includedDates.map(date => [date, included.filter(c => c.date === date).reduce((sum,c) => sum + c.tradingValue, 0)]));
const sectorRows = [...groups.values()].sort((a,b)=>b.turnover-a.turnover).map(g => {
  const dailyCells = includedDates.map(date => `<td title="${fmtMoney(g.dates.get(date) ?? 0)}">${totalByDate.get(date) ? (100 * (g.dates.get(date) ?? 0) / totalByDate.get(date)).toFixed(1) : '0.0'}%</td>`).join('');
  return `<tr><th>${g.label}<small>${g.source} · ${g.code}</small></th>${dailyCells}<td>${fmtMoney(g.turnover)}</td><td>${g.stocks.size.toLocaleString()}</td></tr>`;
}).join('');
const sectorHeader = includedDates.map(date => `<th>${fmtDate(date).slice(5)}</th>`).join('');
const sectorStockRows = [...groups.values()].sort((a,b)=>b.turnover-a.turnover).map(g => {
  const top = [...g.stocks.values()].sort((a,b)=>b.turnover-a.turnover).slice(0,5);
  return `<tr class="group"><th colspan="4">${g.label} <small>${g.source} · ${g.code} · ${fmtMoney(g.turnover)}</small></th></tr>` + top.map((s,i)=>`<tr><td>${i+1}</td><td>${s.code}</td><td>${s.name}</td><td>${fmtMoney(s.turnover)}</td></tr>`).join('');
}).join('');
const daily = includedDates.map(date => ({ date: fmtDate(date), total: totalByDate.get(date) ?? 0 }));
const chartLabels = daily.map(x => x.date);
const chartValues = daily.map(x => x.total);
const trendRows = daily.map(d => `<tr><td>${d.date}</td><td>${fmtMoney(d.total)}</td><td>전체 기준</td></tr>`).join('');
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>미국 활성 보통주 거래대금 보고서</title><style>
:root{color-scheme:dark;--bg:#080d18;--panel:#111a2b;--line:#23324b;--muted:#91a3bd;--text:#ecf2ff;--blue:#65a9ff;--cyan:#43dac6}*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 5% 0,#162744 0,transparent 42%),var(--bg);color:var(--text);font:15px/1.6 Inter,"Segoe UI",sans-serif}main{max-width:1200px;margin:auto;padding:40px 24px 80px}.eyebrow{color:var(--cyan);font-size:12px;letter-spacing:.16em;text-transform:uppercase}h1{font-size:clamp(30px,5vw,52px);line-height:1.1;margin:10px 0}.muted,small{color:var(--muted)}.meta{margin:12px 0 28px}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:24px 0}.card,.panel{background:linear-gradient(145deg,#131f34,#0d1524);border:1px solid var(--line);border-radius:14px;padding:20px}.card label{display:block;color:var(--muted);font-size:12px}.card strong{display:block;font-size:25px;margin-top:5px}.panel{margin:16px 0}.panel h2{margin:0 0 14px;font-size:19px}.grid{display:grid;grid-template-columns:1.3fr .7fr;gap:16px}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:left;border-bottom:1px solid #233149;padding:10px 8px}th{color:var(--muted);font-size:12px;font-weight:600}td:nth-last-child(1){text-align:right}.bar{height:240px;display:flex;align-items:end;gap:4px;border-bottom:1px solid var(--line);padding:15px 0}.bar i{flex:1;min-width:3px;background:linear-gradient(0deg,#3a78d6,var(--cyan));border-radius:4px 4px 0 0;position:relative}.legend{display:flex;justify-content:space-between;color:var(--muted);font-size:11px;margin-top:8px}.notice{border-left:3px solid #e9b65a;background:#2a2417;padding:12px 14px;border-radius:4px;color:#efdbb4;font-size:13px}.pill{display:inline-block;padding:4px 9px;border:1px solid #355074;border-radius:99px;color:#b6d7ff;font-size:12px;margin:3px}@media(max-width:850px){.cards{grid-template-columns:repeat(2,1fr)}.grid{grid-template-columns:1fr}main{padding:28px 14px}.panel{overflow:auto}}@media print{body{background:white;color:#101827}.card,.panel{background:white;border-color:#ccc;break-inside:avoid}.muted,small,th{color:#526078}.notice{background:#fff8e7;color:#4b3b12}}
</style></head><body><main><div class="eyebrow">Market structure · US equities</div><h1>미국 보통주 거래대금</h1><div class="meta muted">운영 공개 API · 기준 거래일 ${fmtDate(latestDate)} · 수집 ${new Date(report.retrievedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} KST</div><div>${markets.map(m=>`<span class="pill">${m} ${totals[m].toLocaleString()}종목</span>`).join('')}</div><section class="cards"><div class="card"><label>활성 보통주</label><strong>${universe.length.toLocaleString()}</strong></div><div class="card"><label>일봉 보유 종목</label><strong>${report.instrumentWithCandlesCount.toLocaleString()}</strong></div><div class="card"><label>집계 거래일</label><strong>${includedDates.length}</strong></div><div class="card"><label>최신일 거래대금</label><strong>${fmtMoney(daily.at(-1)?.total??0)}</strong></div></section><div class="notice">분류 기준: 운영 US stock metadata의 SEC SIC를 우선하고 값이 없으면 KIS ICOD를 사용합니다. 두 원천의 코드는 같은 코드여도 합치지 않았으며, 코드를 섹터명으로 임의 번역하지 않고 공식 분류 코드로 표시합니다. 메타데이터 조회 실패 ${metadataMissing}종목은 분류 조회 실패로 따로 집계했습니다. 금액은 USD, 거래대금 원본 필드 우선이며 결측·0 값은 종가×거래량으로 계산했습니다 (${sourceCounts.closeTimesVolume.toLocaleString()}건 대체).</div><div class="grid"><section class="panel"><h2>전체 거래대금 추이 · USD</h2><div class="bar">${daily.map(d=>`<i title="${d.date}: ${fmtMoney(d.total)}" style="height:${Math.max(2,100*d.total/Math.max(...daily.map(x=>x.total),1))}%"></i>`).join('')}</div><div class="legend"><span>${chartLabels[0]??''}</span><span>${chartLabels.at(-1)??''}</span></div></section><section class="panel"><h2>분류 그룹 거래대금</h2><table><thead><tr><th>분류 그룹</th>${sectorHeader}<th>기간 합계</th><th>종목수</th></tr></thead><tbody>${sectorRows}</tbody></table></section></div><section class="panel"><h2>거래일별 전체 추이</h2><table><thead><tr><th>거래일</th><th>전체 거래대금</th><th>분류 커버리지</th></tr></thead><tbody>${trendRows}</tbody></table></section><section class="panel"><h2>분류 그룹별 주요 종목 거래대금 · 그룹별 상위 5</h2><table><thead><tr><th>#</th><th>티커</th><th>종목</th><th>기간 거래대금</th></tr></thead><tbody>${sectorStockRows}</tbody></table></section><section class="panel muted"><h2>방법과 데이터 범위</h2><p>운영 공개 API <code>/api/public/daily-candles</code>의 공식 활성 COMMON_STOCK universe와 NAS/NYS/AMS 일봉 응답을 사용했습니다. 최근 ${days}개 달력일 이내 응답된 전체 거래일을 포함합니다. 거래대금은 API의 <code>tradingValue</code>를 우선 사용하며, 값이 없거나 0인 경우 종가×거래량으로 보완했습니다.</p><p>유니버스 ${universe.length.toLocaleString()}종목, 일봉 ${included.length.toLocaleString()}행, 일봉 보유 ${report.instrumentWithCandlesCount.toLocaleString()}종목, 30일 일봉 미제공 ${report.missingDailyCandleCount.toLocaleString()}종목, 분류 조회 실패 ${metadataMissing}종목. 시장별 최신일 커버리지: ${markets.map(m=>`${m} ${report.latestDateCoverage[m]}/${totals[m]}`).join(' · ')}. 원본 거래대금 ${sourceCounts.operatingTradingValue.toLocaleString()}행, 종가×거래량 대체 ${sourceCounts.closeTimesVolume.toLocaleString()}행.</p><p>수집 시각: ${report.retrievedAt}. 모든 요청은 GET이며 운영 DB 변경은 없었습니다. 각 SEC SIC/KIS ICOD 분류 코드 그룹별 상위 5종목을 표시합니다. 활성 보통주 중 기간 일봉이 없는 종목은 종목 수 커버리지에서 분리했습니다.</p></section></main></body></html>`;
const outDir = path.join(root, 'reports');
await mkdir(outDir, { recursive: true });
const file = path.join(outDir, `us-active-common-stock-turnover-${latestDate}.html`);
await writeFile(file, html, 'utf8');
console.log(JSON.stringify({ file, summary: { retrievedAt: report.retrievedAt, totals, latestDate, availableTradingDates: includedDates, instrumentCount: universe.length, instrumentWithCandlesCount: report.instrumentWithCandlesCount, missingDailyCandleCount: report.missingDailyCandleCount, metadataMissing, groups: groups.size, candleRows: included.length, latestDateCoverage: report.latestDateCoverage, sourceCounts, totalTurnover: included.reduce((s,c)=>s+c.tradingValue,0), tradingValueSumByLastDate: included.filter(c=>c.date===latestDate).reduce((s,c)=>s+c.tradingValue,0) } }, null, 2));
