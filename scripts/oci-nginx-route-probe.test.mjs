import { describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { probeNginxStockmanRoute, requestText } from "./oci-nginx-route-probe.mjs";

const expectedCommit = "a".repeat(40);
const healthPage = (commit) => `<main><dt>커밋</dt><dd>${commit}</dd></main>`;

function createRequest({ health = { status: "ok" }, healthStatus = 200, page = healthPage(expectedCommit), pageStatus = 200 } = {}) {
  return vi.fn(async (url, options) => {
    if (url.endsWith("/api/health")) return { statusCode: healthStatus, body: JSON.stringify(health) };
    return { statusCode: pageStatus, body: page };
  });
}

describe("OCI Nginx route probe", () => {
  it("checks health and the active release commit through the canonical Stockman vhost", async () => {
    const request = createRequest();
    await expect(probeNginxStockmanRoute({ expectedCommit, request })).resolves.toEqual({ ok: true, commit: expectedCommit });
    expect(request).toHaveBeenNthCalledWith(1, "http://127.0.0.1/api/health", { host: "stockman.r-e.kr" });
    expect(request).toHaveBeenNthCalledWith(2, "http://127.0.0.1/health-check", { host: "stockman.r-e.kr" });
  });

  it("fails safely when the health endpoint is unavailable or degraded", async () => {
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ healthStatus: 503 }) }))
      .resolves.toEqual({ ok: false, reason: "health_http_status" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ health: { status: "degraded" } }) }))
      .resolves.toEqual({ ok: false, reason: "health_degraded" });
  });

  it("rejects a wrong vhost response, missing commit, or release mismatch", async () => {
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ pageStatus: 404 }) }))
      .resolves.toEqual({ ok: false, reason: "health_page_http_status" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ page: "<html>default site</html>" }) }))
      .resolves.toEqual({ ok: false, reason: "health_page_commit_missing" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ page: healthPage("b".repeat(40)) }) }))
      .resolves.toEqual({ ok: false, reason: "release_commit_mismatch" });
  });

  it("does not expose response or network error details", async () => {
    const request = vi.fn().mockRejectedValue(new Error("private host path and credentials"));
    await expect(probeNginxStockmanRoute({ expectedCommit, request }))
      .resolves.toEqual({ ok: false, reason: "health_request_failed" });
  });

  it("requires a full hexadecimal release commit", async () => {
    const request = createRequest();
    await expect(probeNginxStockmanRoute({ expectedCommit: "unknown", request }))
      .resolves.toEqual({ ok: false, reason: "expected_commit_unavailable" });
    expect(request).not.toHaveBeenCalled();
  });

  it("sends the canonical Host header to the selected local virtual server", async () => {
    let receivedHost = "";
    const server = createServer((request, response) => {
      receivedHost = request.headers.host ?? "";
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("ok");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    try {
      const response = await requestText(`http://127.0.0.1:${address.port}/api/health`, { host: "stockman.r-e.kr" });
      expect(response).toEqual({ statusCode: 200, body: "ok" });
      expect(receivedHost).toBe("stockman.r-e.kr");
    } finally {
      server.close();
      await once(server, "close");
    }
  });
});
