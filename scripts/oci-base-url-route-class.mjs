import { isIP } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const LOOPBACK_HOSTNAMES = new Set(["localhost", "[::1]"]);

export function classifyBaseUrlRoute(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "invalid";

    const hostname = parsed.hostname.toLowerCase();
    if (LOOPBACK_HOSTNAMES.has(hostname)) return "loopback";

    if (isIP(hostname) === 4 && Number(hostname.split(".")[0]) === 127) return "loopback";
    return "external";
  } catch {
    return "invalid";
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.stdout.write(classifyBaseUrlRoute(process.argv[2] ?? ""));
}
