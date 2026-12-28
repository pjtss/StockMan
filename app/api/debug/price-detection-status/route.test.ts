import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn(), authorized: vi.fn() }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: mocks.authorized }));

import { GET } from "./route";

describe("GET /api/debug/price-detection-status", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorized.mockReturnValue(true);
  });

  it("requires cron authorization before querying operational state", async () => {
    mocks.authorized.mockReturnValue(false);
    const response = await GET(new Request("https://example.test/api/debug/price-detection-status"));

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("returns bounded aggregates and safe error classes without payloads or raw errors", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ status: "SENDING", count: 2, latest_updated_at: new Date("2026-12-17T01:00:00Z") }] })
      .mockResolvedValueOnce({ rows: [
        { status: "SENDING", attempts: 3, last_error: "Discord HTTP 401 webhook_url_secret", updated_at: new Date("2026-12-17T01:00:00Z") },
        { status: "PROCESSING", attempts: 1, last_error: "discord_delivery_claim_lost_before_send", updated_at: new Date("2026-12-17T00:59:00Z") },
        { status: "PENDING", attempts: 6, last_error: "i.mapToDriverValue is not a function", updated_at: new Date("2026-12-17T00:58:00Z") },
      ] })
      .mockResolvedValueOnce({ rows: [{ status: "PARTIAL", started_at: new Date("2026-12-17T00:58:00Z"), finished_at: new Date("2026-12-17T00:59:00Z"), duration_ms: 60_000, summary: {
        rules: 17, eligibleRules: 17, checked: 16, quoteFailures: 0, matched: 0,
        delivery: { claimed: 2, sent: 0, failed: 2, persistenceFailed: 2, persistenceErrorClasses: { outcome_postgres_40001: 2, snapshot_node_econnreset: 1, outcome_error_type_drizzle_query_error_at_pg: 3, private_detail: 99 }, webhookUrl: "https://secret.test" },
        privatePayload: "must not be returned",
      } }] })
      .mockResolvedValueOnce({ rows: [
        { status: "FAILED", http_status: 429, error_message: "Discord HTTP 429 secret webhook", updated_at: new Date("2026-12-17T01:00:00Z") },
        { status: "FAILED", http_status: null, error_message: "Invalid URL https://discord.com/api/webhooks/secret", updated_at: new Date("2026-12-17T00:59:00Z") },
      ] });

    const response = await GET(new Request("https://example.test/api/debug/price-detection-status"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      ok: true,
      queue: [{ status: "SENDING", count: 2 }],
      recentDeliveries: [
        { status: "SENDING", attempts: 3, errorClass: "discord_http_401" },
        { status: "PROCESSING", attempts: 1, errorClass: "claim_lost_before_send" },
        { status: "PENDING", attempts: 6, errorClass: "drizzle_timestamp_mapper" },
      ],
      recentMessageLogs: [
        { status: "FAILED", httpStatus: 429, errorClass: "discord_http_429" },
        { status: "FAILED", httpStatus: null, errorClass: "other" },
      ],
      recentScans: [{ status: "PARTIAL", durationMs: 60_000, summary: {
        rules: 17, eligibleRules: 17, checked: 16, quoteFailures: 0, matched: 0,
        "delivery.claimed": 2, "delivery.sent": 0, "delivery.failed": 2, "delivery.persistenceFailed": 2,
        "delivery.persistence.outcome_postgres_40001": 2,
        "delivery.persistence.snapshot_node_econnreset": 1,
        "delivery.persistence.outcome_error_type_drizzle_query_error_at_pg": 3,
      } }],
    });
    const output = JSON.stringify(body);
    expect(output).not.toContain("webhook_url_secret");
    expect(output).not.toContain("secret.test");
    expect(output).not.toContain("must not be returned");
    expect(output).not.toContain("private_detail");
    expect(output).not.toContain("externalId");
    expect(output).not.toContain("secret webhook");
    expect(output).not.toContain("/api/webhooks/secret");
  });

  it("fails closed when the database diagnostic is unavailable", async () => {
    mocks.query.mockRejectedValue(new Error("database unavailable"));
    const response = await GET(new Request("https://example.test/api/debug/price-detection-status"));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: "PRICE_DETECTION_STATUS_UNAVAILABLE" });
  });
});
