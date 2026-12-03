import { timingSafeEqual } from "node:crypto";

/** Authorize internal diagnostic requests with the configured cron secret. */
export function isCronRequestAuthorized(request: Pick<Request, "headers">) {
  const expected = process.env.CRON_SECRET ?? "";
  const supplied = request.headers.get("x-cron-secret") ?? "";
  if (!expected || !supplied) return false;

  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}
