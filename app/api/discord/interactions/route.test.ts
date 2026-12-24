import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verifyDiscordSignature: vi.fn() }));

vi.mock("@/lib/discord-interaction-security", () => ({ verifyDiscordSignature: mocks.verifyDiscordSignature }));

import { POST } from "./route";

function request(body: string, signatureHeaders = true) {
  const headers = new Headers();
  if (signatureHeaders) {
    headers.set("x-signature-ed25519", "test-signature");
    headers.set("x-signature-timestamp", "1797350000");
  }
  return new Request("http://localhost/api/discord/interactions", { method: "POST", headers, body });
}

describe("Discord interactions route request validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyDiscordSignature.mockReturnValue(true);
  });

  it("rejects a body above the 512 KiB limit before signature verification", async () => {
    const response = await POST(request("x".repeat(512 * 1024 + 1)));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ ok: false, error: "PAYLOAD_TOO_LARGE" });
    expect(mocks.verifyDiscordSignature).not.toHaveBeenCalled();
  });

  it("rejects an interaction with an invalid signature", async () => {
    mocks.verifyDiscordSignature.mockReturnValue(false);

    const response = await POST(request('{"type":1}'));

    expect(response.status).toBe(401);
    expect(await response.text()).toBe("invalid request signature");
    expect(mocks.verifyDiscordSignature).toHaveBeenCalledWith('{"type":1}', "test-signature", "1797350000");
  });

  it("rejects malformed JSON and non-object JSON after signature verification", async () => {
    const malformed = await POST(request("{"));
    const nonObject = await POST(request("null"));

    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ ok: false, error: "INVALID_JSON" });
    expect(nonObject.status).toBe(400);
    expect(await nonObject.json()).toEqual({ ok: false, error: "INVALID_PAYLOAD" });
    expect(mocks.verifyDiscordSignature).toHaveBeenCalledTimes(2);
  });

  it("acknowledges a signed PING with the PONG interaction type", async () => {
    const response = await POST(request('{"type":1}'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ type: 1 });
  });

  it("keeps disabled indicator commands disabled and acknowledges unknown commands safely", async () => {
    const disabled = await POST(request('{"type":2,"data":{"name":"daily-obv"}}'));
    const unsupported = await POST(request('{"type":2,"data":{"name":"unknown-command"}}'));

    expect(await disabled.json()).toEqual({
      type: 4,
      data: { content: "일봉 OBV·MFI·MACD·DMI·ADL 기능은 현재 비활성화되어 있습니다.", flags: 64 },
    });
    expect(await unsupported.json()).toEqual({ type: 4, data: { content: "지원하지 않는 명령어입니다.", flags: 64 } });
  });
});
