import { describe, expect, it, vi } from "vitest";
import { parseNginxVhostInventory, printNginxVhostInventory } from "./oci-nginx-vhost-inventory.mjs";

const sampleConfig = `nginx: [warn] conflicting server name "_" on 0.0.0.0:80, ignored
http {
    client_max_body_size 32m;
    proxy_read_timeout 75s;
# configuration file /etc/nginx/conf.d/default.conf:
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 4m;
    proxy_read_timeout 60s;
    location / {
        proxy_pass http://127.0.0.1:8080;
        return 301 https://stockman.r-e.kr$request_uri;
    }
}
# configuration file /etc/nginx/conf.d/stockman.conf:
server {
    listen 80;
    server_name _;
    client_max_body_size 20m;
    ssl_certificate /etc/stockman/private.pem;
    location = /api/cron/instrument-fundamentals {
        proxy_read_timeout 4h25m;
        proxy_pass http://127.0.0.1:3000;
    }
}
# configuration file /etc/nginx/conf.d/tls.conf:
server {
    listen 443 ssl;
    server_name stockman.r-e.kr;
    location / {
        proxy_pass http://127.0.0.1:3000;
    }
}
}
`;

describe("OCI Nginx vhost inventory", () => {
  it("lists server routing and safe request-limit metadata with scope", () => {
    expect(parseNginxVhostInventory(sampleConfig)).toEqual({
      httpSettings: { bodyLimits: ["32m"], proxyReadTimeouts: ["75s"] },
      servers: [
      {
        source: "conf.d/default.conf",
        listen: ["80 default_server"],
        serverNames: ["_"],
        bodyLimits: [{ scope: "server", value: "4m" }],
        proxyReadTimeouts: [{ scope: "server", value: "60s" }],
        hasProxyPass: true,
        returnStatuses: ["301"],
      },
      {
        source: "conf.d/stockman.conf",
        listen: ["80"],
        serverNames: ["_"],
        bodyLimits: [{ scope: "server", value: "20m" }],
        proxyReadTimeouts: [{ scope: "nested", value: "4h25m" }],
        hasProxyPass: true,
        returnStatuses: [],
      },
      {
        source: "conf.d/tls.conf",
        listen: ["443 ssl"],
        serverNames: ["stockman.r-e.kr"],
        bodyLimits: [],
        proxyReadTimeouts: [],
        hasProxyPass: true,
        returnStatuses: [],
      },
      ],
    });
  });

  it("does not expose absolute paths outside /etc/nginx", () => {
    const inventory = parseNginxVhostInventory(`# configuration file /opt/private/nginx/custom.conf:\nserver {\n  listen 80;\n  server_name example.test;\n}\n`);
    expect(inventory).toEqual({
      httpSettings: { bodyLimits: [], proxyReadTimeouts: [] },
      servers: [{
        source: "custom.conf",
        listen: ["80"],
        serverNames: ["example.test"],
        bodyLimits: [],
        proxyReadTimeouts: [],
        hasProxyPass: false,
        returnStatuses: [],
      }],
    });
  });

  it("does not print the raw nginx configuration while collecting it", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(printNginxVhostInventory({ run: () => ({ status: 0, stdout: sampleConfig, stderr: "" }) })).toBe(true);
      const lines = output.mock.calls.map(([line]) => line).join("\n");
      expect(lines).toContain("http client_max_body_size=32m proxy_read_timeout=75s");
      expect(lines).toContain("source=conf.d/default.conf listen=80 default_server server_name=_ client_max_body_size=server:4m proxy_read_timeout=server:60s proxy_pass=yes return_status=301");
      expect(lines).toContain("source=conf.d/stockman.conf listen=80 server_name=_ client_max_body_size=server:20m proxy_read_timeout=nested:4h25m proxy_pass=yes return_status=none");
      expect(lines).toContain("source=conf.d/tls.conf listen=443 ssl server_name=stockman.r-e.kr client_max_body_size=unspecified proxy_read_timeout=unspecified proxy_pass=yes return_status=none");
      expect(lines).not.toContain("ssl_certificate");
      expect(lines).not.toContain("proxy_pass http://");
      expect(lines).not.toContain("private.pem");
    } finally {
      output.mockRestore();
    }
  });

  it("reports only a bounded reason when nginx -T fails", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(printNginxVhostInventory({ run: () => ({ status: 1, stdout: "secret config", stderr: "private failure" }) })).toBe(false);
      expect(output.mock.calls).toEqual([["Nginx vhost inventory unavailable (nginx -T failed)."]]);
    } finally {
      output.mockRestore();
    }
  });
});
