import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ webhook: vi.fn() }));
vi.mock("@/lib/discord-config", () => ({ loadFeatureDiscordDebugWebhook: mocks.webhook }));
vi.mock("@/lib/discord-message", () => ({ sendDiscordMessage: (channel: string, url: string, init: RequestInit) => fetch(url, init) }));

describe("data management Discord reporting", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.webhook.mockReset().mockResolvedValue("https://discord.example/debug");
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("sends one bounded debug message for multiple failures and suppresses repeats", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const { reportDataManagementFailure } = await import("./data-management-discord");
    const input = { operation: "db-retention" as const, failures: { table_a: "57014", table_b: "42P01" }, requestId: "run:123" };
    expect(await reportDataManagementFailure(input)).toMatchObject({ sent: true });
    expect(await reportDataManagementFailure(input)).toMatchObject({ sent: false, reason: "deduplicated" });
    expect(mocks.webhook).toHaveBeenCalledWith("db-retention");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.content).toContain("table_a: 57014");
    expect(payload.content).toContain("table_b: 42P01");
    expect(payload.allowed_mentions).toEqual({ parse: [] });
  });

  it("does not expose raw errors or block retries after delivery failure", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    const { reportDataManagementFailure } = await import("./data-management-discord");
    const input = { operation: "health-probe-retention" as const, failures: { table: "postgresql://secret", "@everyone": "secret value" }, requestId: "https://secret" };
    expect(await reportDataManagementFailure(input)).toMatchObject({ sent: false });
    expect(await reportDataManagementFailure(input)).toMatchObject({ sent: true });
    const body = fetchMock.mock.calls[1][1].body as string;
    expect(body).not.toContain("secret");
    expect(body).not.toContain("@everyone");
  });

  it("does not send without a configured webhook or failures", async () => {
    mocks.webhook.mockResolvedValue("");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { reportDataManagementFailure } = await import("./data-management-discord");
    expect(await reportDataManagementFailure({ operation: "db-retention", failures: {} })).toMatchObject({ reason: "no_failure" });
    expect(await reportDataManagementFailure({ operation: "db-retention", failures: { table: "TEST" } })).toMatchObject({ reason: "webhook_not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
