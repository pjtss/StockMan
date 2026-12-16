export type DailyBulkCandle = { date: string; open: number; high: number; low: number; close: number; volume: number; tradingValue: number; fetchedAt: string };
export type DailyBulkItem = { market: string; code: string; name: string; candles: DailyBulkCandle[] };

/** Preserve requested code order and exchange order without rescanning every group. */
export function buildDailyCandleBulkItems(codes: string[], grouped: Map<string, DailyBulkItem>) {
  const byCode = new Map<string, DailyBulkItem[]>();
  for (const item of grouped.values()) {
    const matches = byCode.get(item.code);
    if (matches) matches.push(item);
    else byCode.set(item.code, [item]);
  }
  return codes.flatMap(code => (byCode.get(code) ?? []).map(item => {
    const candles = item.candles.reverse();
    let dataUpdatedAt: string | null = null;
    for (let i = 0; i < candles.length; i++) {
      const fetchedAt = candles[i].fetchedAt;
      if (dataUpdatedAt === null || fetchedAt > dataUpdatedAt) dataUpdatedAt = fetchedAt;
    }
    return { market: item.market, code, name: item.name, candles, metadata: {
      latestCandleDate: candles[candles.length - 1]?.date ?? null,
      dataUpdatedAt,
      returnedCount: candles.length,
    } };
  }));
}
