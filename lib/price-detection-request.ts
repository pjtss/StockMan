export function priceDetectionClientKey(request: Request) {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

export function hasSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin) return false;
    const requestUrl = new URL(request.url);
    // Next.js may construct request.url using its internal HTTP listener behind nginx.
    // Accept the public HTTPS origin only for the canonical Host forwarded by nginx.
    if (request.headers.get("host")?.toLowerCase() === "stockman.r-e.kr") {
      return parsed.origin === "https://stockman.r-e.kr";
    }
    return parsed.origin === requestUrl.origin;
  } catch { return false; }
}

export async function readBoundedJson(request: Request, maxBytes = 4_096): Promise<{ ok: true; value: unknown } | { ok: false; error: "INVALID_JSON" | "BODY_TOO_LARGE" }> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return { ok: false, error: "BODY_TOO_LARGE" };
  if (!request.body) return { ok: false, error: "INVALID_JSON" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) { await reader.cancel(); return { ok: false, error: "BODY_TOO_LARGE" }; }
      chunks.push(value);
    }
  } catch { return { ok: false, error: "INVALID_JSON" }; }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) }; }
  catch { return { ok: false, error: "INVALID_JSON" }; }
}
