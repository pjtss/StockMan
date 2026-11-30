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
