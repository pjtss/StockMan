export type DailyBulkCandle = { date: string; open: number; high: number; low: number; close: number; volume: number; tradingValue: number; fetchedAt: string };
export type DailyBulkItem = { market: string; code: string; name: string; candles: DailyBulkCandle[] };

/** Preserve requested code order and exchange order without rescanning every group. */
export function buildDailyCandleBulkItems(codes: string[], grouped: Map<string, DailyBulkItem>) {
  const byCode = new Map<string, Array<{
    market: string;
    code: string;
    name: string;
    candles: DailyBulkCandle[];
    metadata: { latestCandleDate: string | null; dataUpdatedAt: string | null; returnedCount: number };
  }>>();
  for (const item of grouped.values()) {
    const matches = byCode.get(item.code);
    const sourceCandles = item.candles;
    const candles = new Array<DailyBulkCandle>(sourceCandles.length);
    let dataUpdatedAt: string | null = null;
    for (let outputIndex = 0, sourceIndex = sourceCandles.length - 1; sourceIndex >= 0; outputIndex++, sourceIndex--) {
      const candle = sourceCandles[sourceIndex];
      candles[outputIndex] = candle;
      if (dataUpdatedAt === null || candle.fetchedAt > dataUpdatedAt) dataUpdatedAt = candle.fetchedAt;
    }
    const normalized = { market: item.market, code: item.code, name: item.name, candles, metadata: {
      latestCandleDate: sourceCandles[0]?.date ?? null,
      dataUpdatedAt,
      returnedCount: sourceCandles.length,
    } };
    if (matches) matches.push(normalized);
    else byCode.set(item.code, [normalized]);
  }
  return codes.flatMap(code => byCode.get(code) ?? []);
}
