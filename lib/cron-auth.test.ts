import { afterEach, describe, expect, it } from "vitest";

import { isCronRequestAuthorized } from "./cron-auth";

const originalSecret = process.env.CRON_SECRET;

afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalSecret;
});

describe("isCronRequestAuthorized", () => {
  it("accepts only an exact x-cron-secret match", () => {
    process.env.CRON_SECRET = "test-secret-123";

    expect(isCronRequestAuthorized(new Request("https://example.test", { headers: { "x-cron-secret": "test-secret-123" } }))).toBe(true);
    expect(isCronRequestAuthorized(new Request("https://example.test", { headers: { "x-cron-secret": "test-secret" } }))).toBe(false);
    expect(isCronRequestAuthorized(new Request("https://example.test", { headers: { authorization: "Bearer test-secret-123" } }))).toBe(false);
    expect(isCronRequestAuthorized(new Request("https://example.test"))).toBe(false);
  });

  it("fails closed when the server secret is not configured", () => {
    delete process.env.CRON_SECRET;

    expect(isCronRequestAuthorized(new Request("https://example.test", { headers: { "x-cron-secret": "anything" } }))).toBe(false);
  });
});
