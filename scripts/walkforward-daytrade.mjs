import "./load-local-env.mjs";
import { Client } from "pg";
import { commonStockEligibilitySql } from "./instrument-eligibility.mjs";
import { simulateLongOutcome } from "./daytrade-fill-simulation.mjs";
import { calculateDaytradeFeatures, DAYTRADE_FEATURE_PROFILES, matchesDaytradeFeatureProfile, resolveDaytradeRiskFractions } from "./daytrade-research-features.mjs";
import { buildWalkForwardRanges, compareProfitableWinRateCandidates, isWalkForwardPromotable, wilsonLowerBound } from "./walkforward-daytrade-utils.mjs";
import { loadPublicDaytradeDataset } from "./public-daytrade-dataset.mjs";

const market = process.env.MARKET === "US" ? "US" : "KR";
const candlesTable = market === "KR" ? "kr_instrument_universe_candles" : "us_instrument_universe_candles";
const universeTable = market === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe";
const marketTimeZone = market === "KR" ? "Asia/Seoul" : "America/New_York";
const source = process.env.DAYTRADE_SOURCE === "OPERATING_PUBLIC_API" ? "OPERATING_PUBLIC_API" : "LOCAL_DB";
const feeBps = Number(process.env.DAYTRADE_FEE_BPS ?? 20);
const slippageBps = Number(process.env.DAYTRADE_SLIPPAGE_BPS ?? 0);
const days = Math.max(180, Number(process.env.DAYTRADE_LOOKBACK_DAYS ?? 720));

const featureCache = new WeakMap();
function featuresFor(rows) { let features = featureCache.get(rows); if (!features) { features = calculateDaytradeFeatures(rows); featureCache.set(rows, features); } return features; }
const signalCache = new WeakMap();
function signalIndicesFor(rows, profileId) {
  let byProfile = signalCache.get(rows);
  if (!byProfile) { byProfile = new Map(); signalCache.set(rows, byProfile); }
  if (!byProfile.has(profileId)) {
    const profile = DAYTRADE_FEATURE_PROFILES.find((candidate) => candidate.id === profileId);
    if (!profile) throw new Error(`UNKNOWN_DAYTRADE_FEATURE_PROFILE:${profileId}`);
    const features = featuresFor(rows);
    const firstIndex = ["ema_trend_bullish_flow", "ema_trend_bullish", "ema_trend_flow", "ema_trend", "ema20_bullish", "ema20", "ema9_bullish", "bullish", "obv_adl_flow"].includes(profileId) ? 35 : 20;
    const indices = [];
    for (let index = firstIndex; index < rows.length - 1; index += 1) {
      if (features[index].rvol != null && matchesDaytradeFeatureProfile(features[index], profile)) indices.push(index);
    }
    byProfile.set(profileId, indices);
  }
  return byProfile.get(profileId);
}

function evaluate(groups, config, range, costs = { feeBps, slippageBps }) {
  const returns = [];
  for (const rows of groups.values()) {
    const features = featuresFor(rows);
    for (const index of signalIndicesFor(rows, config.profile)) {
      const date = rows[index].date;
      if (date < range.from || (range.to && date >= range.to) || features[index].rvol < config.rvol) continue;
      const finalHoldDate = rows[index + config.hold];
      // Purge signals whose maximum label window crosses a split or the available history end.
      if (!finalHoldDate || (range.to && finalHoldDate.date >= range.to)) continue;
      const feature = features[index];
      const entry = rows[index + 1]?.open;
      const riskFractions = resolveDaytradeRiskFractions({ riskMode: config.riskMode, stop: config.stop, target: config.target, atr14: feature.atr14, entryPrice: entry });
      if (!riskFractions) continue;
      const outcome = simulateLongOutcome(rows, index, { ...config, ...riskFractions }, costs);
      if (outcome) returns.push(outcome.returnPct);
    }
  }
  const wins = returns.filter((value) => value > 0).length;
  return {
    ...config,
    signals: returns.length,
    wins,
    winRate: returns.length ? wins / returns.length : 0,
    averageReturn: returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : 0,
    totalReturn: returns.reduce((sum, value) => sum + value, 0),
  };
}

const client = source === "LOCAL_DB" ? new Client({ connectionString: process.env.DATABASE_URL }) : null;
if (client) await client.connect();
try {
  let groups = new Map();
  let sourceRowCount = 0;
  let sourceMetadata = null;
  if (source === "OPERATING_PUBLIC_API") {
    const publicApiConcurrency = Math.max(1, Math.min(3, Math.trunc(Number(process.env.DAYTRADE_PUBLIC_API_CONCURRENCY) || 1)));
    const dataset = await loadPublicDaytradeDataset({
      market,
      concurrency: publicApiConcurrency,
      onProgress: ({ completedBatches, totalBatches }) => {
        if (completedBatches === totalBatches || completedBatches % 5 === 0) console.error(`[walkforward] public daily batches ${completedBatches}/${totalBatches}`);
      },
    });
    groups = dataset.groups;
    sourceRowCount = dataset.metadata.sourceRows;
    sourceMetadata = dataset.metadata;
  } else {
    const eligibility = commonStockEligibilitySql(market, "u");
    const query = `
    SELECT c.market, c.code, c.candle_date AS date, c.open, c.high, c.low, c.close, c.volume
      FROM ${candlesTable} c
      JOIN ${universeTable} u ON u.market = c.market AND u.code = c.code
     WHERE c.timeframe = 'D'
       AND c.candle_date < to_char((CURRENT_TIMESTAMP AT TIME ZONE '${marketTimeZone}')::date, 'YYYYMMDD')
       AND c.candle_date >= to_char((CURRENT_TIMESTAMP AT TIME ZONE '${marketTimeZone}')::date - $1::int, 'YYYYMMDD')
       AND c.open > 0 AND c.close > 0 AND c.volume > 0
       AND c.high >= GREATEST(c.open, c.close) AND c.low <= LEAST(c.open, c.close) AND c.high >= c.low
       AND ${eligibility}
     ORDER BY c.market, c.code, c.candle_date`;
    const result = await client.query(query, [days]);
    sourceRowCount = result.rowCount;
    for (const row of result.rows) {
      const key = `${row.market}:${row.code}`;
      const rows = groups.get(key) ?? [];
      rows.push({ date: String(row.date), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume) });
      groups.set(key, rows);
    }
  }

  const dates = [...new Set([...groups.values()].flatMap((rows) => rows.map((row) => row.date)))].sort();
  const ranges = buildWalkForwardRanges(dates);

  const configs = [];
  for (const profile of DAYTRADE_FEATURE_PROFILES)
    for (const riskMode of ["PCT", "ATR"])
      for (const rvol of [0.7, 1, 1.5, 2])
        for (const target of [0.75, 1, 1.5, 2, 3])
          for (const stop of [0.75, 1, 1.5, 2])
            for (const hold of [1, 3, 5, 10]) configs.push({ profile: profile.id, riskMode, rvol, target, stop, hold });

  const trainingCandidates = configs.map((config) => evaluate(groups, config, ranges.train))
    .filter((item) => item.signals >= 30 && item.averageReturn > 0)
    .sort(compareProfitableWinRateCandidates);
  const trainResults = trainingCandidates.slice(0, 10);
  const validationResults = trainResults.map((selected) => ({
    selected,
    validation: evaluate(groups, selected, ranges.validation),
  })).filter((item) => item.validation.signals >= 30 && item.validation.averageReturn > 0)
    .sort((a, b) => compareProfitableWinRateCandidates(a.validation, b.validation));
  const chosen = validationResults[0] ?? null;
  const finalTest = chosen ? evaluate(groups, chosen.selected, ranges.finalTest) : null;
  const costStressMultiplier = 1.5;
  const stressedCostResult = chosen ? evaluate(groups, chosen.selected, ranges.finalTest, {
    feeBps: feeBps * costStressMultiplier,
    slippageBps: slippageBps * costStressMultiplier,
  }) : null;
  const lowerBound = finalTest ? wilsonLowerBound(finalTest.wins, finalTest.signals) : 0;
  const localParts = Object.fromEntries(new Intl.DateTimeFormat("en", { timeZone: marketTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  const marketToday = `${localParts.year}${localParts.month}${localParts.day}`;
  const parseDate = (value) => Date.UTC(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6, 8)));
  const latestDate = dates.at(-1) ?? null;
  const dataAgeCalendarDays = latestDate ? Math.floor((parseDate(marketToday) - parseDate(latestDate)) / 86400000) : null;
  const dataFreshness = dataAgeCalendarDays !== null && dataAgeCalendarDays >= 0 && dataAgeCalendarDays <= 7 ? "CURRENT_ENOUGH_FOR_RESEARCH" : "STALE_DATA";
  const promotable = isWalkForwardPromotable(finalTest, dataFreshness, 100, 0.51, stressedCostResult);

  console.log(JSON.stringify({
    market, marketTimeZone, lookbackDays: days, feeBps, slippageBps,
    asOfDate: latestDate,
    marketToday,
    dataAgeCalendarDays,
    dataFreshness,
    source,
    sourceMetadata,
    sourceRows: sourceRowCount,
    instrumentCount: groups.size,
    splitDates: ranges.splitDates,
    configCount: configs.length,
    featureProfileCount: DAYTRADE_FEATURE_PROFILES.length,
    positiveExpectancyTrainingCandidates: trainingCandidates.length,
    selectedTrainingCandidates: trainResults.length,
    positiveExpectancyValidationCandidates: validationResults.length,
    selectionPolicy: "positive-expectancy configurations only; fixed-risk parameters are percentage points converted to fractions, ATR parameters are ATR multiples; training and validation rank by Wilson 95% win-rate lower bound, then observed win rate, expectancy, and sample size; only the selected candidate is evaluated on the untouched final holdout",
    outcomeUnit: "independent signal outcomes; simultaneous positions and capital allocation are not modeled",
    finalTest: finalTest ? { ...finalTest, winRateWilson95LowerBound: lowerBound } : null,
    costStress: { multiplier: costStressMultiplier, feeBps: feeBps * costStressMultiplier, slippageBps: slippageBps * costStressMultiplier, result: stressedCostResult },
    promotionPolicy: { maximumDataAgeCalendarDays: 7, minimumFinalTestSignals: 100, requiresPositiveAverageReturnAfterCost: true, requiresWilson95LowerBoundAbove: 0.51, requiresPositiveAverageReturnAtCostStressMultiplier: costStressMultiplier },
    promotable,
  }, null, 2));
} finally {
  await client?.end();
}
