import { spawnSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function stripComment(line) {
  let quote = "";
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) quote = "";
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "#") return line.slice(0, index);
  }
  return line;
}

function braceDelta(line) {
  let quote = "";
  let escaped = false;
  let delta = 0;
  for (const character of line) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) quote = "";
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") delta += 1;
    if (character === "}") delta -= 1;
  }
  return delta;
}

function safeValue(value) {
  return value.replace(/[^A-Za-z0-9_.*:$\[\]@/+ -]/g, "?").slice(0, 240);
}

export function parseNginxVhostInventory(configText) {
  const inventory = [];
  const httpSettings = { bodyLimits: [], proxyReadTimeouts: [] };
  let source = "unknown";
  let block = null;
  let depth = 0;
  let httpDepth = 0;

  for (const rawLine of String(configText).split(/\r?\n/)) {
    const sourceMatch = rawLine.match(/^# configuration file (.+):\s*$/);
    if (sourceMatch) {
      const configPath = sourceMatch[1].replace(/\\/g, "/");
      source = configPath.startsWith("/etc/nginx/")
        ? configPath.slice("/etc/nginx/".length)
        : basename(configPath);
      continue;
    }

    const line = stripComment(rawLine);
    if (block == null && /^\s*server\s*\{/.test(line)) {
      block = {
        source,
        listen: [],
        serverNames: [],
        bodyLimits: [],
        proxyReadTimeouts: [],
        hasProxyPass: false,
        returnStatuses: [],
      };
      depth = braceDelta(line);
      if (httpDepth > 0) httpDepth += depth;
      continue;
    }
    if (block == null) {
      if (httpDepth === 0 && /^\s*http\s*\{/.test(line)) {
        httpDepth = braceDelta(line);
        continue;
      }
      if (httpDepth > 0) {
        if (httpDepth === 1) {
          const bodyLimit = line.match(/^\s*client_max_body_size\s+([0-9]+(?:[kKmMgG])?);/);
          if (bodyLimit) httpSettings.bodyLimits.push(bodyLimit[1]);

          const proxyReadTimeout = line.match(/^\s*proxy_read_timeout\s+((?:[0-9]+(?:ms|s|m|h|d|w|M|y))+);/);
          if (proxyReadTimeout) httpSettings.proxyReadTimeouts.push(proxyReadTimeout[1]);
        }
        httpDepth += braceDelta(line);
      }
      continue;
    }

    const directive = line.match(/^\s*(listen|server_name)\s+([^;]+);/);
    if (directive) {
      const value = safeValue(directive[2].trim().replace(/\s+/g, " "));
      if (directive[1] === "listen") block.listen.push(value);
      else block.serverNames.push(value);
    }

    const bodyLimit = line.match(/^\s*client_max_body_size\s+([0-9]+(?:[kKmMgG])?);/);
    if (bodyLimit) block.bodyLimits.push({ scope: depth === 1 ? "server" : "nested", value: bodyLimit[1] });

    const proxyReadTimeout = line.match(/^\s*proxy_read_timeout\s+((?:[0-9]+(?:ms|s|m|h|d|w|M|y))+);/);
    if (proxyReadTimeout) block.proxyReadTimeouts.push({ scope: depth === 1 ? "server" : "nested", value: proxyReadTimeout[1] });

    if (/^\s*proxy_pass\s+[^;]+;/.test(line)) block.hasProxyPass = true;

    const returnStatus = line.match(/^\s*return\s+([0-9]{3})(?:\s|;)/);
    if (returnStatus) block.returnStatuses.push(returnStatus[1]);

    const delta = braceDelta(line);
    depth += delta;
    if (httpDepth > 0) httpDepth += delta;
    if (depth <= 0) {
      inventory.push({
        source: safeValue(block.source),
        listen: block.listen,
        serverNames: block.serverNames,
        bodyLimits: block.bodyLimits,
        proxyReadTimeouts: block.proxyReadTimeouts,
        hasProxyPass: block.hasProxyPass,
        returnStatuses: block.returnStatuses,
      });
      block = null;
      depth = 0;
    }
  }

  return { httpSettings, servers: inventory };
}

export function printNginxVhostInventory({ run = spawnSync } = {}) {
  const result = run("nginx", ["-T"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    console.log("Nginx vhost inventory unavailable (nginx -T failed).");
    return false;
  }

  const parsed = parseNginxVhostInventory(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  if (parsed.servers.length === 0) {
    console.log("Nginx vhost inventory unavailable (no server blocks found).");
    return false;
  }

  console.log("Nginx vhost inventory (sanitized routing and request-limit directives):");
  const httpBodyLimits = parsed.httpSettings.bodyLimits.join(",") || "unspecified";
  const httpProxyReadTimeouts = parsed.httpSettings.proxyReadTimeouts.join(",") || "unspecified";
  console.log(`http client_max_body_size=${httpBodyLimits} proxy_read_timeout=${httpProxyReadTimeouts}`);
  for (const entry of parsed.servers) {
    const bodyLimits = entry.bodyLimits.map(({ scope, value }) => `${scope}:${value}`).join(",") || "unspecified";
    const proxyReadTimeouts = entry.proxyReadTimeouts.map(({ scope, value }) => `${scope}:${value}`).join(",") || "unspecified";
    console.log(`source=${entry.source} listen=${entry.listen.join(",") || "(none)"} server_name=${entry.serverNames.join(",") || "(none)"} client_max_body_size=${bodyLimits} proxy_read_timeout=${proxyReadTimeouts} proxy_pass=${entry.hasProxyPass ? "yes" : "no"} return_status=${entry.returnStatuses.join(",") || "none"}`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  printNginxVhostInventory();
}
