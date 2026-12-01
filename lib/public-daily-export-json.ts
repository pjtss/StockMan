/**
 * Removes insignificant JSON whitespace from the comma-separated ticker JSON
 * returned by one PostgreSQL export batch while preserving quoted strings.
 */
export function minifyPublicDailyExportBatch(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  let writeOffset = 0;
  let insideString = false;
  let escaped = false;

  for (let readOffset = 0; readOffset < bytes.length; readOffset += 1) {
    const byte = bytes[readOffset];
    if (insideString) {
      bytes[writeOffset] = byte;
      writeOffset += 1;
      if (escaped) escaped = false;
      else if (byte === 0x5c) escaped = true;
      else if (byte === 0x22) insideString = false;
      continue;
    }

    if (byte === 0x22) {
      insideString = true;
      bytes[writeOffset] = byte;
      writeOffset += 1;
    } else if (byte !== 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) {
      bytes[writeOffset] = byte;
      writeOffset += 1;
    }
  }

  return bytes.subarray(0, writeOffset);
}

const COMPACT_V4_CANDLE_FIELD_COUNT = 8;

/** Convert one compact-v3 SQL batch into the compact-v4 aligned column layout. */
export function convertCompactV3BatchToCompactV4(value: string): string {
  const batch = JSON.parse(value) as {
    ticker: unknown[][];
    marketCap: unknown[][];
    daily: unknown[][];
  };
  if (!Array.isArray(batch.ticker) || !Array.isArray(batch.marketCap) || !Array.isArray(batch.daily)
      || batch.ticker.length !== batch.marketCap.length || batch.ticker.length !== batch.daily.length) {
    throw new Error("INVALID_PUBLIC_DAILY_EXPORT_BATCH");
  }

  for (const daily of batch.daily) {
    const candles = daily[0];
    if (!Array.isArray(candles)) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_CANDLES");
    const columns = Array.from({ length: COMPACT_V4_CANDLE_FIELD_COUNT }, () => [] as unknown[]);
    for (const candle of candles) {
      if (!Array.isArray(candle) || candle.length !== COMPACT_V4_CANDLE_FIELD_COUNT) {
        throw new Error("INVALID_PUBLIC_DAILY_EXPORT_CANDLE_TUPLE");
      }
      for (let fieldIndex = 0; fieldIndex < COMPACT_V4_CANDLE_FIELD_COUNT; fieldIndex += 1) {
        columns[fieldIndex].push(candle[fieldIndex]);
      }
    }
    daily[0] = columns;
  }

  return JSON.stringify(batch);
}
