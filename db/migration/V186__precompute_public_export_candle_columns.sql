ALTER TABLE public_daily_export_candle_summaries
  ADD COLUMN compact_candle_columns JSON;

WITH expanded AS (
  SELECT summary.market, summary.code, candle.ordinality, candle.candle_json
    FROM public_daily_export_candle_summaries summary
    CROSS JOIN LATERAL json_array_elements(summary.compact_candles)
      WITH ORDINALITY AS candle(candle_json, ordinality)
), columnar AS (
  SELECT market, code,
         json_build_array(
           json_agg(candle_json -> 0 ORDER BY ordinality),
           json_agg(candle_json -> 1 ORDER BY ordinality),
           json_agg(candle_json -> 2 ORDER BY ordinality),
           json_agg(candle_json -> 3 ORDER BY ordinality),
           json_agg(candle_json -> 4 ORDER BY ordinality),
           json_agg(candle_json -> 5 ORDER BY ordinality),
           json_agg(candle_json -> 6 ORDER BY ordinality),
           json_agg(candle_json -> 7 ORDER BY ordinality)
         ) AS compact_candle_columns
    FROM expanded
   GROUP BY market, code
)
UPDATE public_daily_export_candle_summaries summary
   SET compact_candle_columns = columnar.compact_candle_columns
  FROM columnar
 WHERE summary.market = columnar.market
   AND summary.code = columnar.code;

ALTER TABLE public_daily_export_candle_summaries
  ALTER COLUMN compact_candle_columns SET NOT NULL,
  ADD CONSTRAINT public_daily_export_candle_summaries_columns_check CHECK (
    json_array_length(compact_candle_columns) = 8
    AND json_array_length(compact_candle_columns -> 0) = returned_count
    AND json_array_length(compact_candle_columns -> 1) = returned_count
    AND json_array_length(compact_candle_columns -> 2) = returned_count
    AND json_array_length(compact_candle_columns -> 3) = returned_count
    AND json_array_length(compact_candle_columns -> 4) = returned_count
    AND json_array_length(compact_candle_columns -> 5) = returned_count
    AND json_array_length(compact_candle_columns -> 6) = returned_count
    AND json_array_length(compact_candle_columns -> 7) = returned_count
  );
