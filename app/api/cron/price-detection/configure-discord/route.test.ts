import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorized: false,
  load: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/lib/cron-auth", () => ({ isCronRequestAuthorized: () => mocks.authorized }));
vi.mock("@/lib/feature-module-settings", () => ({
  loadFeatureModuleSettings: mocks.load,
  saveFeatureModuleSettings: mocks.save,
}));

import { GET, POST } from "./route";

function request(body: unknown, authorized = true) {
  mocks.authorized = authorized;
  return new Request("https://stockman.example/api/cron/price-detection/configure-discord", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": authorized ? "test-secret" : "" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/cron/price-detection/configure-discord", () => {
  beforeEach(() => {
    mocks.authorized = false;
    mocks.load.mockReset().mockResolvedValue({ enabled: true, startTime: "00:00", endTime: "23:59", cooldownSeconds: 60, intervalSeconds: 60, activeDays: [1, 2, 3, 4, 5], featureSettings: { discordFormat: { username: "STOCKMAN" } } });
    mocks.save.mockReset().mockResolvedValue({});
  });

  it("requires CRON_SECRET before reading configuration", async () => {
    const response = await POST(request({ webhookUrl: "https://discord.com/api/webhooks/123456789012345678/test-token" }, false));
    expect(response.status).toBe(401);
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("rejects non-Discord webhook hosts without persisting them", async () => {
    const response = await POST(request({ webhookUrl: "https://di하는scord.com/api/webhooks/123456789012345678/test-token" }));
    expect(response.status).toBe(400);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("stores only the verified official webhook and never returns its value", async () => {
    const webhookUrl = "https://discord.com/api/webhooks/123456789012345678/test-token";
    const response = await POST(request({ webhookUrl }));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toMatchObject({ ok: true, configured: true });
    expect(JSON.stringify(payload)).not.toContain(webhookUrl);
    expect(mocks.save).toHaveBeenCalledWith("price-detection", expect.objectContaining({
      featureSettings: { discordFormat: { username: "STOCKMAN", webhookUrl } },
    }));
  });

  it("rejects oversized bodies before parsing or saving", async () => {
    mocks.authorized = true;
    const response = await POST(new Request("https://stockman.example/api/cron/price-detection/configure-discord", {
      method: "POST",
      headers: { "content-type": "application/json", "x-cron-secret": "test-secret" },
      body: JSON.stringify({ webhookUrl: `https://discord.com/api/webhooks/${"1".repeat(5_000)}/token` }),
    }));
    expect(response.status).toBe(413);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/price-detection/configure-discord", () => {
  it("returns only configured status for an authorized request", async () => {
    mocks.authorized = true;
    const webhookUrl = "https://discord.com/api/webhooks/123456789012345678/test-token";
    mocks.load.mockResolvedValue({ featureSettings: { discordFormat: { webhookUrl } } });
    const response = await GET(new Request("https://stockman.example/api/cron/price-detection/configure-discord", { headers: { "x-cron-secret": "test-secret" } }));
    const payload = await response.json();
    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, configured: true, storage: "database" });
    expect(JSON.stringify(payload)).not.toContain(webhookUrl);
  });

  it("does not read configuration without CRON_SECRET", async () => {
    mocks.authorized = false;
    mocks.load.mockClear();
    const response = await GET(new Request("https://stockman.example/api/cron/price-detection/configure-discord"));
    expect(response.status).toBe(401);
    expect(mocks.load).not.toHaveBeenCalled();
  });
});
