import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HEALTH_URL = "http://127.0.0.1/api/health";
const STOCKMAN_HOST = "stockman.r-e.kr";
const EXPECTED_COMMIT_PATTERN = /^[0-9a-f]{40}$/i;

export function stockmanLoopbackLookup(_hostname, options, callback) {
  const resolve = typeof options === "function" ? options : callback;
  if (options?.all) {
    resolve(null, [{ address: "127.0.0.1", family: 4 }]);
    return;
  }
  resolve(null, "127.0.0.1", 4);
}

export function requestText(url, { host = STOCKMAN_HOST, timeoutMs = 8_000, lookup } = {}) {
  return new Promise((resolve, reject) => {
    const transport = new URL(url).protocol === "https:" ? https : http;
    const request = transport.get(url, {
      headers: { host },
      timeout: timeoutMs,
      ...(lookup ? { lookup, family: 4 } : {}),
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => resolve({ statusCode: response.statusCode ?? 0, headers: response.headers, body }));
      response.on("error", reject);
      response.on("aborted", () => reject(new Error("response aborted")));
    });
    // Socket inactivity alone does not bound a slowly streaming response.
    const deadline = setTimeout(() => request.destroy(new Error("request deadline")), timeoutMs);
    request.on("close", () => clearTimeout(deadline));
    request.on("timeout", () => request.destroy(new Error("request timeout")));
    request.on("error", reject);
  });
}

export async function probeNginxStockmanRoute({ expectedCommit, request = requestText,
  retryDelay = () => new Promise(resolve => setTimeout(resolve, 250)) } = {}) {
  if (typeof expectedCommit !== "string" || !EXPECTED_COMMIT_PATTERN.test(expectedCommit)) {
    return { ok: false, reason: "expected_commit_unavailable" };
  }

  let routeResponse;
  try {
    routeResponse = await request(HEALTH_URL, { host: STOCKMAN_HOST });
  } catch {
    return { ok: false, reason: "nginx_http_route_request_failed" };
  }
  const expectedHealthLocation = `https://${STOCKMAN_HOST}/api/health`;
  if (![301, 302, 307, 308].includes(routeResponse.statusCode)
    || routeResponse.headers?.location !== expectedHealthLocation) {
    return { ok: false, reason: "canonical_https_redirect_missing" };
  }

  async function requestCanonical(url) {
    const options = { host: STOCKMAN_HOST, lookup: stockmanLoopbackLookup };
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await request(url, options);
        if (attempt > 0 || ![502, 503, 504].includes(response.statusCode)) return response;
      } catch (error) {
        if (attempt > 0) throw error;
      }
      await retryDelay();
    }
  }

  let healthResponse;
  try {
    healthResponse = await requestCanonical(expectedHealthLocation);
  } catch {
    return { ok: false, reason: "canonical_https_health_request_failed" };
  }
  if (healthResponse.statusCode !== 200) {
    return { ok: false, reason: "health_http_status" };
  }

  let health;
  try {
    health = JSON.parse(healthResponse.body);
  } catch {
    return { ok: false, reason: "health_invalid_json" };
  }
  if (health.status !== "ok") return { ok: false, reason: "health_degraded" };

  let healthPageResponse;
  try {
    healthPageResponse = await requestCanonical(`https://${STOCKMAN_HOST}/health-check`);
  } catch {
    return { ok: false, reason: "health_page_request_failed" };
  }
  if (healthPageResponse.statusCode !== 200) {
    return { ok: false, reason: "health_page_http_status" };
  }

  const commitLabelIndex = healthPageResponse.body.indexOf("커밋");
  const commit = commitLabelIndex >= 0
    ? healthPageResponse.body.slice(commitLabelIndex, commitLabelIndex + 512).match(/\b([0-9a-f]{40})\b/i)?.[1] ?? null
    : null;
  if (!commit) return { ok: false, reason: "health_page_commit_missing" };
  if (commit.toLowerCase() !== expectedCommit.toLowerCase()) {
    return { ok: false, reason: "release_commit_mismatch" };
  }
  return { ok: true, commit };
}

async function runProbe() {
  const releasePath = process.argv[2];
  if (!releasePath) {
    console.error("Nginx route probe failed: reason=release_path_missing");
    process.exitCode = 1;
    return;
  }

  let expectedCommit;
  try {
    expectedCommit = JSON.parse(readFileSync(path.join(releasePath, "build-info.json"), "utf8")).commit;
  } catch {
    expectedCommit = null;
  }

  const result = await probeNginxStockmanRoute({ expectedCommit });
  if (!result.ok) {
    console.error(`Nginx route probe failed: reason=${result.reason}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Nginx route probe passed: commit=${result.commit}`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) await runProbe();
