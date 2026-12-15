import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyDiscordSignature } from "./discord-interaction-security";

describe("Discord interaction signature verification", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  const timestamp = "1797350000";
  const body = '{"type":1,"message":"한글"}';
  const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString("hex");

  it("accepts a genuine signature over the exact UTF-8 body and timestamp", () => {
    expect(verifyDiscordSignature(body, signature, timestamp, publicHex)).toBe(true);
  });

  it("rejects changes to the body, timestamp, signature and public key", () => {
    const otherKey = generateKeyPairSync("ed25519").publicKey
      .export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
    expect(verifyDiscordSignature(body + " ", signature, timestamp, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, signature, timestamp + "1", publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, (signature[0] === "0" ? "1" : "0") + signature.slice(1), timestamp, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, signature, timestamp, otherKey)).toBe(false);
  });

  it("rejects missing or malformed headers and keys", () => {
    expect(verifyDiscordSignature(body, null, timestamp, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, signature, null, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, "z".repeat(128), timestamp, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, signature.slice(2), timestamp, publicHex)).toBe(false);
    expect(verifyDiscordSignature(body, signature, timestamp, "invalid")).toBe(false);
  });
});
