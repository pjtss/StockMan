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

/**
 * Expands the internal compact-v2 batch representation back into the public
 * object contract. Each database row is an 11-value JSON array; the returned
 * string is already compact JSON and can be written directly to gzip.
 */
export function expandPublicDailyExportPackedBatch(value: string): string {
  const rows: unknown = JSON.parse(`[${value}]`);
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("EMPTY_PUBLIC_DAILY_EXPORT_BATCH");
  const objects = rows.map((row) => {
    if (!Array.isArray(row) || row.length !== 11 || !Array.isArray(row[7])) {
      throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_ROW");
    }
    return {
      ticker: { market: row[0], code: row[1], name: row[2] },
      marketCap: { value: row[3], currency: row[4], observedAt: row[5], fetchedAt: row[6] },
      daily: {
        candles: row[7],
        metadata: { latestCandleDate: row[8], dataUpdatedAt: row[9], returnedCount: row[10] },
      },
    };
  });
  return objects.map((item) => JSON.stringify(item)).join(",");
}
