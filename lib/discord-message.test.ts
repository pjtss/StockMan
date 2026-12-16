import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("@/lib/db", () => ({ getPool: () => ({ query }) }));

import { sendDiscordMessage } from "@/lib/discord-message";

describe("sendDiscordMessage", () => {
  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValueOnce({ rows: [{ id: "12" }] }).mockResolvedValueOnce({ rows: [] });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("records the message and result without persisting the webhook secret", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "discord-42" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await sendDiscordMessage("MARKET_RSS", "https://discord.com/api/webhooks/1/secret-token?wait=true", {
      method: "POST", body: JSON.stringify({ content: "NVDA alert", allowed_mentions: { parse: [] } }),
    });

    expect(response.status).toBe(200);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][1]).toEqual(["MARKET_RSS", "NVDA alert", JSON.stringify({ content: "NVDA alert", allowed_mentions: { parse: [] } })]);
    expect(query.mock.calls[1][1]).toEqual(["12", "SENT", 200, "discord-42", null]);
    expect(JSON.stringify(query.mock.calls)).not.toContain("secret-token");
  });

  it("waits for Discord's message response to capture the created message ID", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "discord-43" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendDiscordMessage("BREAKING_NEWS", "https://discord.com/api/webhooks/1/secret-token", {
      method: "POST", body: JSON.stringify({ content: "alert" }),
    });

    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("wait")).toBe("true");
    expect(query.mock.calls[1][1][3]).toBe("discord-43");
  });

  it("stores a failed request outcome and rethrows the transport error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("request failed for https://discord.com/api/webhooks/1/secret-token")));

    await expect(sendDiscordMessage("SEC_EDGAR", "https://discord.com/api/webhooks/1/secret-token", { method: "POST", body: "{}" }))
      .rejects.toThrow("[WEBHOOK_URL_REDACTED]");
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][1][1]).toBe("request failed for [WEBHOOK_URL_REDACTED]");
  });

  it("redacts interaction webhook tokens that use a versioned API path", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("request failed for https://discord.com/api/v10/webhooks/123456/interaction-secret")));

    await expect(sendDiscordMessage("DISCORD_INTERACTION", "https://discord.com/api/v10/webhooks/123456/interaction-secret", { method: "PATCH", body: "{}" }))
      .rejects.toThrow("[WEBHOOK_URL_REDACTED]");

    expect(query.mock.calls[1][1][1]).toBe("request failed for [WEBHOOK_URL_REDACTED]");
    expect(JSON.stringify(query.mock.calls)).not.toContain("interaction-secret");
  });
});
