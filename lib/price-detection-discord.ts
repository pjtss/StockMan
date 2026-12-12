export function isOfficialPriceDetectionDiscordWebhook(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.hostname === "discord.com"
      && !url.port
      && !url.username
      && !url.password
      && !url.search
      && !url.hash
      && /^\/api\/webhooks\/\d+\/[^/]+$/.test(url.pathname);
  } catch {
    return false;
  }
}
