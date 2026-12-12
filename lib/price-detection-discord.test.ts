import { describe, expect, it } from "vitest";
import { isOfficialPriceDetectionDiscordWebhook } from "@/lib/price-detection-discord";

describe("price detection Discord webhook URL", () => {
  it("accepts only HTTPS webhook URLs on the official Discord host", () => {
    expect(isOfficialPriceDetectionDiscordWebhook("https://discord.com/api/webhooks/123456789012345678/a_secret-token")).toBe(true);
    expect(isOfficialPriceDetectionDiscordWebhook("https://di하는scord.com/api/webhooks/123456789012345678/a_secret-token")).toBe(false);
    expect(isOfficialPriceDetectionDiscordWebhook("http://discord.com/api/webhooks/123456789012345678/a_secret-token")).toBe(false);
    expect(isOfficialPriceDetectionDiscordWebhook("https://discord.com.evil.example/api/webhooks/123456789012345678/a_secret-token")).toBe(false);
    expect(isOfficialPriceDetectionDiscordWebhook("https://discord.com:444/api/webhooks/123456789012345678/a_secret-token")).toBe(false);
    expect(isOfficialPriceDetectionDiscordWebhook("https://user@discord.com/api/webhooks/123456789012345678/a_secret-token")).toBe(false);
  });
});
