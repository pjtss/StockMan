export type MultiTimeframeKey = "D" | "W" | "M";

export type MultiTimeframeCandleGroups<Candle> = Record<MultiTimeframeKey, Candle[]>;

export type MultiTimeframeCandleRow = {
  market: string;
  code: string;
  timeframe: MultiTimeframeKey;
};

/** Group ordered market candle rows without allocating a composite key per row. */
export function groupMultiTimeframeCandleRows<Row extends MultiTimeframeCandleRow, Candle>(
  rows: readonly Row[],
  toCandle: (row: Row) => Candle,
): Map<string, Map<string, MultiTimeframeCandleGroups<Candle>>> {
  const markets = new Map<string, Map<string, MultiTimeframeCandleGroups<Candle>>>();

  for (const row of rows) {
    let instruments = markets.get(row.market);
    if (!instruments) {
      instruments = new Map();
      markets.set(row.market, instruments);
    }

    let groups = instruments.get(row.code);
    if (!groups) {
      groups = { D: [], W: [], M: [] };
      instruments.set(row.code, groups);
    }

    groups[row.timeframe].push(toCandle(row));
  }

  return markets;
}
