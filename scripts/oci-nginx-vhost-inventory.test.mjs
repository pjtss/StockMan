import { describe, expect, it, vi } from "vitest";
import { parseNginxVhostInventory, printNginxVhostInventory } from "./oci-nginx-vhost-inventory.mjs";

const sampleConfig = `nginx: [warn] conflicting server name "_" on 0.0.0.0:80, ignored
# configuration file /etc/nginx/conf.d/default.conf:
server {
    listen 80 default_server;
    server_name _;
    location / {
        proxy_pass http://127.0.0.1:8080;
    }
}
# configuration file /etc/nginx/conf.d/stockman.conf:
server {
    listen 80;
    server_name _;
    ssl_certificate /etc/stockman/private.pem;
}
# configuration file /etc/nginx/conf.d/tls.conf:
server {
    listen 443 ssl;
    server_name stockman.r-e.kr;
}
`;

describe("OCI Nginx vhost inventory", () => {
  it("lists only server source, listen, and server_name directives", () => {
    expect(parseNginxVhostInventory(sampleConfig)).toEqual([
      { source: "conf.d/default.conf", listen: ["80 default_server"], serverNames: ["_"] },
      { source: "conf.d/stockman.conf", listen: ["80"], serverNames: ["_"] },
      { source: "conf.d/tls.conf", listen: ["443 ssl"], serverNames: ["stockman.r-e.kr"] },
    ]);
  });

  it("does not expose absolute paths outside /etc/nginx", () => {
    const inventory = parseNginxVhostInventory(`# configuration file /opt/private/nginx/custom.conf:\nserver {\n  listen 80;\n  server_name example.test;\n}\n`);
    expect(inventory).toEqual([
      { source: "custom.conf", listen: ["80"], serverNames: ["example.test"] },
    ]);
  });

  it("does not print the raw nginx configuration while collecting it", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(printNginxVhostInventory({ run: () => ({ status: 0, stdout: sampleConfig, stderr: "" }) })).toBe(true);
      const lines = output.mock.calls.map(([line]) => line).join("\n");
      expect(lines).toContain("source=conf.d/default.conf listen=80 default_server server_name=_");
      expect(lines).toContain("source=conf.d/stockman.conf listen=80 server_name=_");
      expect(lines).not.toContain("ssl_certificate");
      expect(lines).not.toContain("proxy_pass");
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
