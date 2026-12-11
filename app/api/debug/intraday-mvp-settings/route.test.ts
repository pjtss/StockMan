import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: { enabled: true, startTime: "00:00", endTime: "23:59", activeDays: [1, 2, 3, 4, 5], intervalSeconds: 60, featureSettings: { intradayMvpPolicy: { windowMinutes: 5, thresholdPercent: 5, webhookUrl: "https://discord.example/secret" } } },
  policy: { windowMinutes: 5, thresholdPercent: 5, threshold: 0.05, requiredSamples: 5, windowMs: 300_000 },
  saved: vi.fn(async () => undefined),
  invalidated: vi.fn(),
  user: { id: "u1", username: "tester" } as null | { id: string; username: string },
}));

vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: async () => mocks.settings, saveFeatureModuleSettings: mocks.saved }));
vi.mock("@/lib/intraday-mvp-policy", () => ({ loadIntradayMvpPolicy: async () => mocks.policy, invalidateIntradayMvpPolicyCache: mocks.invalidated }));
vi.mock("@/lib/intraday-detection-worker", () => ({ getIntradayWorkerSnapshot: () => ({ status: "RUNNING", lastTickAt: 1, lastError: "private detail" }) }));
vi.mock("@/lib/user-auth", () => ({ requireUserSession: async () => mocks.user }));

import { GET, POST } from "./route";

function authorizedRequest(url: string, init: RequestInit = {}) {
  return new Request(url, { ...init, headers: { ...init.headers, "x-cron-secret": "test-secret" } });
}

describe("intraday MVP settings diagnostics", () => {
  beforeEach(() => { mocks.saved.mockClear(); mocks.invalidated.mockClear(); mocks.user = { id: "u1", username: "tester" }; vi.stubEnv("CRON_SECRET", "test-secret"); });

  it("returns stored and effective settings without exposing webhook or worker error details", async () => {
    const response = await GET(authorizedRequest("https://example.com/api/debug/intraday-mvp-settings"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.policy).toMatchObject({ stored: { windowMinutes: 5, thresholdPercent: 5 }, effective: { windowMinutes: 5, thresholdPercent: 5 }, matchesStored: true });
    expect(body.discordWebhookConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain("discord.example");
    expect(JSON.stringify(body)).not.toContain("private detail");
  });

  it("allows an authenticated policy update and invalidates the effective policy cache", async () => {
    mocks.policy = { windowMinutes: 1, thresholdPercent: 1, threshold: 0.01, requiredSamples: 1, windowMs: 60_000 };
    const response = await POST(authorizedRequest("https://example.com/api/debug/intraday-mvp-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMinutes: 1, thresholdPercent: 1 }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, policy: { windowMinutes: 1, thresholdPercent: 1 } });
    expect(mocks.saved).toHaveBeenCalledWith("intraday-mvp", expect.objectContaining({ featureSettings: expect.objectContaining({ intradayMvpPolicy: expect.objectContaining({ windowMinutes: 1, thresholdPercent: 1 }) }) }));
    expect(mocks.invalidated).toHaveBeenCalledOnce();
  });

  it("rejects unauthenticated diagnostics and writes", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const getResponse = await GET(new Request("https://example.com/api/debug/intraday-mvp-settings"));
    const response = await POST(new Request("https://example.com/api/debug/intraday-mvp-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMinutes: 1, thresholdPercent: 1 }) }));
    expect(getResponse.status).toBe(401);
    expect(response.status).toBe(401);
    expect(mocks.saved).not.toHaveBeenCalled();
  });

  it("rejects invalid policies", async () => {
    const response = await POST(authorizedRequest("https://example.com/api/debug/intraday-mvp-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ windowMinutes: 2, thresholdPercent: 1 }) }));
    expect(response.status).toBe(400);
    expect(mocks.saved).not.toHaveBeenCalled();
  });
});
