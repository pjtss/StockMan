import { describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { probeNginxStockmanRoute, requestText, stockmanLoopbackLookup } from "./oci-nginx-route-probe.mjs";

const expectedCommit = "a".repeat(40);
const healthPage = (commit) => `<main><dt>커밋</dt><dd>${commit}</dd></main>`;

function createRequest({ redirectStatus = 301, redirectLocation = "https://stockman.r-e.kr/api/health", health = { status: "ok" }, healthStatus = 200, page = healthPage(expectedCommit), pageStatus = 200 } = {}) {
  return vi.fn(async (url, options) => {
    if (url === "http://127.0.0.1/api/health") return { statusCode: redirectStatus, headers: { location: redirectLocation }, body: "" };
    if (url.endsWith("/api/health")) return { statusCode: healthStatus, body: JSON.stringify(health) };
    return { statusCode: pageStatus, body: page };
  });
}

describe("OCI Nginx route probe", () => {
  it("retries transient canonical failures and still requires the expected release", async () => {
    const request = createRequest();
    request.mockImplementationOnce(async () => ({ statusCode: 301, headers: { location: "https://stockman.r-e.kr/api/health" } }));
    request.mockRejectedValueOnce(new Error("temporary failure"));
    const retryDelay = vi.fn(async () => {});
    await expect(probeNginxStockmanRoute({ expectedCommit, request, retryDelay }))
      .resolves.toEqual({ ok: true, commit: expectedCommit });
    expect(retryDelay).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("does not accept a persistent failure after retry", async () => {
    const request = createRequest({ healthStatus: 503 });
    const retryDelay = vi.fn(async () => {});
    await expect(probeNginxStockmanRoute({ expectedCommit, request, retryDelay }))
      .resolves.toEqual({ ok: false, reason: "health_http_status" });
    expect(retryDelay).toHaveBeenCalledTimes(1);
  });
  it("checks health and the active release commit through the canonical Stockman vhost", async () => {
    const request = createRequest();
    await expect(probeNginxStockmanRoute({ expectedCommit, request })).resolves.toEqual({ ok: true, commit: expectedCommit });
    expect(request).toHaveBeenNthCalledWith(1, "http://127.0.0.1/api/health", { host: "stockman.r-e.kr" });
    expect(request).toHaveBeenNthCalledWith(2, "https://stockman.r-e.kr/api/health", expect.objectContaining({
      host: "stockman.r-e.kr",
      lookup: stockmanLoopbackLookup,
    }));
    expect(request).toHaveBeenNthCalledWith(3, "https://stockman.r-e.kr/health-check", expect.objectContaining({
      host: "stockman.r-e.kr",
      lookup: stockmanLoopbackLookup,
    }));
  });

  it("fails safely when the health endpoint is unavailable or degraded", async () => {
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ healthStatus: 503 }) }))
      .resolves.toEqual({ ok: false, reason: "health_http_status" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ health: { status: "degraded" } }) }))
      .resolves.toEqual({ ok: false, reason: "health_degraded" });
  });

  it("requires the HTTP vhost to redirect to the canonical HTTPS endpoint", async () => {
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ redirectStatus: 404 }) }))
      .resolves.toEqual({ ok: false, reason: "canonical_https_redirect_missing" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ redirectLocation: "https://wrong.example/api/health" }) }))
      .resolves.toEqual({ ok: false, reason: "canonical_https_redirect_missing" });
  });

  it("rejects a wrong vhost response, missing commit, or release mismatch", async () => {
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ pageStatus: 404 }) }))
      .resolves.toEqual({ ok: false, reason: "health_page_http_status" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ page: "<html>default site</html>" }) }))
      .resolves.toEqual({ ok: false, reason: "health_page_commit_missing" });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ page: healthPage("b".repeat(40)) }) }))
      .resolves.toEqual({ ok: false, reason: "release_commit_mismatch" });
  });

  it("extracts the build commit from the streamed React server component payload", async () => {
    const streamedPage = '<script>self.__next_f.push([1,"children: 커밋; value: ' + expectedCommit + '"])</script>';
    await expect(probeNginxStockmanRoute({ expectedCommit, request: createRequest({ page: streamedPage }) }))
      .resolves.toEqual({ ok: true, commit: expectedCommit });
  });

  it("does not expose response or network error details", async () => {
    const request = vi.fn().mockRejectedValue(new Error("private host path and credentials"));
    await expect(probeNginxStockmanRoute({ expectedCommit, request }))
      .resolves.toEqual({ ok: false, reason: "nginx_http_route_request_failed" });
  });

  it("distinguishes a local Nginx route failure from canonical HTTPS health failure", async () => {
    const request = createRequest();
    request.mockRejectedValueOnce(new Error("private local failure"));
    await expect(probeNginxStockmanRoute({ expectedCommit, request }))
      .resolves.toEqual({ ok: false, reason: "nginx_http_route_request_failed" });

    const canonicalHttpsRequest = vi.fn(async (url) => {
      if (url === "http://127.0.0.1/api/health") {
        return { statusCode: 301, headers: { location: "https://stockman.r-e.kr/api/health" }, body: "" };
      }
      throw new Error("private canonical failure");
    });
    await expect(probeNginxStockmanRoute({ expectedCommit, request: canonicalHttpsRequest }))
      .resolves.toEqual({ ok: false, reason: "canonical_https_health_request_failed" });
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
      expect(response).toMatchObject({ statusCode: 200, body: "ok" });
      expect(receivedHost).toBe("stockman.r-e.kr");
    } finally {
      server.close();
      await once(server, "close");
    }
  });

  it("resolves canonical HTTPS requests to loopback with IPv4 lookup contracts", () => {
    const standardLookup = vi.fn();
    stockmanLoopbackLookup("stockman.r-e.kr", { family: 4 }, standardLookup);
    expect(standardLookup).toHaveBeenCalledWith(null, "127.0.0.1", 4);

    const allLookup = vi.fn();
    stockmanLoopbackLookup("stockman.r-e.kr", { all: true, family: 4 }, allLookup);
    expect(allLookup).toHaveBeenCalledWith(null, [{ address: "127.0.0.1", family: 4 }]);
  });
});
