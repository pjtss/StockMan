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
  let source = "unknown";
  let block = null;
  let depth = 0;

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
      block = { source, listen: [], serverNames: [] };
      depth = braceDelta(line);
      continue;
    }
    if (block == null) continue;

    const directive = line.match(/^\s*(listen|server_name)\s+([^;]+);/);
    if (directive) {
      const value = safeValue(directive[2].trim().replace(/\s+/g, " "));
      if (directive[1] === "listen") block.listen.push(value);
      else block.serverNames.push(value);
    }

    depth += braceDelta(line);
    if (depth <= 0) {
      inventory.push({
        source: safeValue(block.source),
        listen: block.listen,
        serverNames: block.serverNames,
      });
      block = null;
      depth = 0;
    }
  }

  return inventory;
}

export function printNginxVhostInventory({ run = spawnSync } = {}) {
  const result = run("nginx", ["-T"], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    console.log("Nginx vhost inventory unavailable (nginx -T failed).");
    return false;
  }

  const inventory = parseNginxVhostInventory(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  if (inventory.length === 0) {
    console.log("Nginx vhost inventory unavailable (no server blocks found).");
    return false;
  }

  console.log("Nginx vhost inventory (sanitized listen/server_name directives):");
  for (const entry of inventory) {
    console.log(`source=${entry.source} listen=${entry.listen.join(",") || "(none)"} server_name=${entry.serverNames.join(",") || "(none)"}`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  printNginxVhostInventory();
}
