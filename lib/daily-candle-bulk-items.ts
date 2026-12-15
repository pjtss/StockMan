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
    return { market: item.market, code, name: item.name, candles, metadata: {
      latestCandleDate: candles.at(-1)?.date ?? null,
      dataUpdatedAt: candles.reduce<string | null>((latest, candle) => !latest || candle.fetchedAt > latest ? candle.fetchedAt : latest, null),
      returnedCount: candles.length,
    } };
  }));
}
