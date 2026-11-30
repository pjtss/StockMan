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

const PACKED_PUBLIC_FIELDS = [
  '{"ticker":{"market":',
  ',"code":',
  ',"name":',
  '},"marketCap":{"value":',
  ',"currency":',
  ',"observedAt":',
  ',"fetchedAt":',
  '},"daily":{"candles":',
  ',"metadata":{"latestCandleDate":',
  ',"dataUpdatedAt":',
  ',"returnedCount":',
] as const;

/**
 * Expands comma-separated 11-value SQL tuples into the public object JSON in
 * one UTF-8 byte pass. It copies JSON tokens verbatim, removes only whitespace
 * outside quoted strings, and avoids JSON.parse plus per-ticker allocations.
 */
export function expandPublicDailyExportPackedBatch(value: string, expectedRows: number): Buffer {
  if (!Number.isSafeInteger(expectedRows) || expectedRows < 1 || expectedRows > 1_000) {
    throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_ROW_COUNT");
  }

  const source = Buffer.from(value, "utf8");
  if (source.length === 0) throw new Error("EMPTY_PUBLIC_DAILY_EXPORT_BATCH");
  const output = Buffer.allocUnsafe(source.length + expectedRows * 256 + 16);
  let readOffset = 0;
  let writeOffset = 0;
  let rowCount = 0;
  const isWhitespace = (byte: number) => byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d;
  const skipWhitespace = () => {
    while (readOffset < source.length && isWhitespace(source[readOffset])) readOffset += 1;
  };
  const writeAscii = (text: string) => {
    const written = output.write(text, writeOffset, "ascii");
    if (written !== text.length) throw new Error("PUBLIC_DAILY_EXPORT_PACKED_OUTPUT_OVERFLOW");
    writeOffset += written;
  };
  const copyByte = () => { output[writeOffset++] = source[readOffset++]; };

  while (readOffset < source.length) {
    skipWhitespace();
    if (readOffset >= source.length) break;
    if (source[readOffset++] !== 0x5b) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_ROW");
    if (rowCount > 0) writeAscii(",");

    for (let field = 0; field < PACKED_PUBLIC_FIELDS.length; field += 1) {
      skipWhitespace();
      writeAscii(PACKED_PUBLIC_FIELDS[field]);
      const firstByte = source[readOffset];

      if (firstByte === 0x22) {
        // Preserve the opening quote, then honor JSON backslash escapes until
        // the matching unescaped quote.
        copyByte();
        let escaped = false;
        let closed = false;
        while (readOffset < source.length) {
          const byte = source[readOffset];
          copyByte();
          if (escaped) escaped = false;
          else if (byte === 0x5c) escaped = true;
          else if (byte === 0x22) { closed = true; break; }
        }
        if (!closed) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_STRING");
      } else if (firstByte === 0x5b || firstByte === 0x7b) {
        const first = source[readOffset++];
        output[writeOffset++] = first;
        const expectedClosers = [first === 0x5b ? 0x5d : 0x7d];
        let insideString = false;
        let escaped = false;
        while (readOffset < source.length && expectedClosers.length > 0) {
          const byte = source[readOffset++];
          if (insideString) {
            output[writeOffset++] = byte;
            if (escaped) escaped = false;
            else if (byte === 0x5c) escaped = true;
            else if (byte === 0x22) insideString = false;
            continue;
          }
          if (byte === 0x22) {
            output[writeOffset++] = byte;
            insideString = true;
          } else if (isWhitespace(byte)) {
            continue;
          } else {
            output[writeOffset++] = byte;
            if (byte === 0x5b) expectedClosers.push(0x5d);
            else if (byte === 0x7b) expectedClosers.push(0x7d);
            else if (byte === 0x5d || byte === 0x7d) {
              if (expectedClosers.pop() !== byte) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_NESTING");
            }
          }
        }
        if (expectedClosers.length > 0 || insideString) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_NESTING");
      } else {
        const valueStart = readOffset;
        while (readOffset < source.length && source[readOffset] !== 0x2c && source[readOffset] !== 0x5d) {
          const byte = source[readOffset++];
          if (!isWhitespace(byte)) output[writeOffset++] = byte;
        }
        if (readOffset === valueStart) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_VALUE");
      }

      skipWhitespace();
      if (field < PACKED_PUBLIC_FIELDS.length - 1) {
        if (source[readOffset++] !== 0x2c) throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_FIELD_COUNT");
      } else if (source[readOffset++] !== 0x5d) {
        throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_ROW_END");
      }
    }

    writeAscii("}}}");
    rowCount += 1;
    skipWhitespace();
    if (readOffset < source.length && source[readOffset++] !== 0x2c) {
      throw new Error("INVALID_PUBLIC_DAILY_EXPORT_PACKED_BATCH_SEPARATOR");
    }
  }

  if (rowCount !== expectedRows) throw new Error("PUBLIC_DAILY_EXPORT_PACKED_ROW_COUNT_MISMATCH");
  return output.subarray(0, writeOffset);
}
