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
    const candles = [...item.candles].reverse();
    let dataUpdatedAt: string | null = null;
    for (let i = 0; i < candles.length; i++) {
      const fetchedAt = candles[i].fetchedAt;
      if (dataUpdatedAt === null || fetchedAt > dataUpdatedAt) dataUpdatedAt = fetchedAt;
    }
    const normalized = { market: item.market, code: item.code, name: item.name, candles, metadata: {
      latestCandleDate: candles[candles.length - 1]?.date ?? null,
      dataUpdatedAt,
      returnedCount: candles.length,
    } };
    if (matches) matches.push(normalized);
    else byCode.set(item.code, [normalized]);
  }
  return codes.flatMap(code => byCode.get(code) ?? []);
}
