import { sql, type SQL } from "drizzle-orm";
import { validDailyCandleSql } from "@/lib/candle-sql-quality";

type Market = "KR" | "US";
type SqlExecutor = (statement: SQL) => Promise<unknown>;

const TABLES: Record<Market, { source: string; cache: string }> = {
  KR: {
    source: "kr_instrument_universe_candles",
    cache: "kr_recent_daily_candles",
  },
  US: {
    source: "us_instrument_universe_candles",
    cache: "us_recent_daily_candles",
  },
};

const tradingValueExpression = (region: Market, alias: string) => region === "KR"
  ? `CASE WHEN ${alias}.trading_value > '-Infinity' AND ${alias}.trading_value < 'Infinity'
       THEN ${alias}.trading_value::double precision
       ELSE ${alias}.close * ${alias}.volume
     END`
  : `CASE WHEN ${alias}.trading_value > '-Infinity'::numeric AND ${alias}.trading_value < 'Infinity'::numeric
       THEN ${alias}.trading_value::double precision
       ELSE ${alias}.close * ${alias}.volume
     END`;

function candleSummarySql(region: Market) {
  const value = tradingValueExpression(region, "recent");
  const fetchedAt = `to_char(recent.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const candleFields = ["recent.candle_date", "recent.open", "recent.high", "recent.low", "recent.close", "recent.volume", value, fetchedAt];
  return {
    compact: `json_agg(json_build_array(recent.candle_date, recent.open, recent.high, recent.low, recent.close, recent.volume, ${value}, ${fetchedAt}) ORDER BY recent.candle_date ASC)`,
    compactColumns: `json_build_array(${candleFields.map((field) => `COALESCE(json_agg(${field} ORDER BY recent.candle_date ASC), '[]'::json)`).join(", ")})`,
    full: `json_agg(json_build_object('date', recent.candle_date, 'open', recent.open, 'high', recent.high, 'low', recent.low, 'close', recent.close, 'volume', recent.volume, 'tradingValue', ${value}, 'fetchedAt', ${fetchedAt}) ORDER BY recent.candle_date ASC)`,
  };
}

/** Keep the bounded daily read cache and its public 20-candle summary current with a candle upsert. */
export async function refreshRecentDailyCandleCache(
  execute: SqlExecutor,
  region: Market,
  exchange: string,
  code: string,
) {
  const { source, cache } = TABLES[region];
  const sourceTable = sql.raw(source);
  const cacheTable = sql.raw(cache);
  const validCandle = sql.raw(validDailyCandleSql("c"));
  const summaryExpressions = candleSummarySql(region);

  await execute(sql`
    WITH recent AS MATERIALIZED (
      SELECT c.market, c.code, c.timeframe, c.candle_date,
             c.open, c.high, c.low, c.close, c.volume, c.trading_value, c.fetched_at
        FROM ${sourceTable} c
       WHERE c.market = ${exchange}
         AND c.code = ${code}
         AND c.timeframe = 'D'
         AND ${validCandle}
       ORDER BY c.candle_date DESC
       LIMIT 22
    ), summary_recent AS MATERIALIZED (
      SELECT * FROM recent ORDER BY candle_date DESC LIMIT 20
    ), upserted AS (
      INSERT INTO ${cacheTable}
        (market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at)
      SELECT market, code, timeframe, candle_date, open, high, low, close, volume, trading_value, fetched_at
        FROM recent
      ON CONFLICT (market, code, candle_date) DO UPDATE
        SET timeframe = EXCLUDED.timeframe,
            open = EXCLUDED.open,
            high = EXCLUDED.high,
            low = EXCLUDED.low,
            close = EXCLUDED.close,
            volume = EXCLUDED.volume,
            trading_value = EXCLUDED.trading_value,
            fetched_at = EXCLUDED.fetched_at
      RETURNING candle_date
    )
    , summary_upserted AS (
      INSERT INTO public_daily_export_candle_summaries
        (market, code, compact_candles, compact_candle_columns, full_candles, latest_candle_date, data_updated_at, returned_count)
      SELECT recent.market, recent.code,
             ${sql.raw(summaryExpressions.compact)},
             ${sql.raw(summaryExpressions.compactColumns)},
             ${sql.raw(summaryExpressions.full)},
             MAX(recent.candle_date), MAX(recent.fetched_at), COUNT(*)::int
        FROM summary_recent recent
       GROUP BY recent.market, recent.code
      ON CONFLICT (market, code) DO UPDATE
        SET compact_candles = EXCLUDED.compact_candles,
            compact_candle_columns = EXCLUDED.compact_candle_columns,
            full_candles = EXCLUDED.full_candles,
            latest_candle_date = EXCLUDED.latest_candle_date,
            data_updated_at = EXCLUDED.data_updated_at,
            returned_count = EXCLUDED.returned_count
      RETURNING code
    ), summary_deleted AS (
      DELETE FROM public_daily_export_candle_summaries summary
       WHERE summary.market = ${exchange}
         AND summary.code = ${code}
         AND NOT EXISTS (SELECT 1 FROM recent)
      RETURNING summary.code
    )
    DELETE FROM ${cacheTable} cached
     WHERE cached.market = ${exchange}
       AND cached.code = ${code}
       AND NOT EXISTS (SELECT 1 FROM recent WHERE recent.candle_date = cached.candle_date)
       AND (SELECT COUNT(*) FROM upserted) >= 0
  `);
}
