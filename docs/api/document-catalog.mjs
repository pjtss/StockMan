import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

const root = process.cwd();
const docsRoot = join(root, "docs");
const catalogPath = join(root, "public", "document-catalog.json");
const manualsRoot = join(root, "public", "manuals");
const apiReferencePath = join(root, "public", "api-reference.md");
const llmsPath = join(root, "public", "llms.txt");
const docsIndexPath = join(docsRoot, "README.md");
const publicationPolicyPath = join(root, "scripts", "document-publication-policy.json");
const publicationPolicy = JSON.parse(await readFile(publicationPolicyPath, "utf8"));
const allowedExtensions = new Set([".md", ".json", ".html"]);
const linkableAssetExtensions = new Set([...allowedExtensions, ".csv", ".docx", ".xlsx"]);
const preservedBinaryExtensions = new Set([".csv", ".docx", ".xlsx"]);
const excludedSegments = new Set(["scratch", "__pycache__", "debug-history"]);
const excludedFiles = new Set(["DEVELOPMENT_LOG.md", "route-inventory.json"]);
const localOnlyOperationalAssets = new Set(publicationPolicy.localOnlyAssets.map((asset) => asset.path.replace(/^docs\//, "")));
const maxRelatedDocuments = 20;

function normalizePath(path) {
  return path.split(sep).join("/");
}

function documentIdFromPath(path) {
  return path.replace(/\.(?:md|json|html)$/i, "").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase();
}

function isPublicationExcluded(sourcePath, isDirectory = false) {
  const normalized = normalizePath(sourcePath);
  return publicationPolicy.excludedPaths.some((item) => {
    if (item.except?.includes(normalized)) return false;
    if (item.match === "exact") return normalized === item.path;
    if (item.match !== "prefix" || !normalized.startsWith(item.path)) return false;
    return !(isDirectory && item.except?.some((exception) => exception.startsWith(`${normalized.replace(/\/$/, "")}/`)));
  });
}

function containsCredentialLikeValue(content) {
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)) return true;
  const tokenPatterns = [
    /(?:^|[^A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})(?![A-Za-z0-9_])/,
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
    /\bAIza[0-9A-Za-z_-]{35}\b/,
    /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/,
  ];
  if (tokenPatterns.some((pattern) => pattern.test(content))) return true;
  const webhookPattern = /https?:\/\/(?:discord(?:app)?\.com\/api\/webhooks|hooks\.slack\.com\/services)\/[^\s"'<>]+/gi;
  if ([...content.matchAll(webhookPattern)].some(([value]) => !/(?:\$\{|YOUR|REDACT|PLACEHOLDER|EXAMPLE|<|>)/i.test(value))) return true;
  const assignmentPattern = /^\s*(?:export\s+)?(?:(?:const|let|var)\s+)?([A-Z][A-Z0-9_]*(?:API_KEY|APPKEY|APPSECRET|SECRET|TOKEN|PASSWORD|WEBHOOK_URL|DATABASE_URL|SERVICE_ROLE_KEY)[A-Z0-9_]*)\s*[:=]\s*(.*?)\s*$/gim;
  const assignments = [...content.matchAll(assignmentPattern)];
  if (assignments.some(([, , rawValue]) => {
    const value = rawValue.trim().replace(/^(?:['"`])|(?:['"`])$/g, "");
    if (!value || /^(?:null|undefined|none|process\.env(?:\.[A-Z0-9_]+)?|\$\{[^}]+\}|<[^>]+>|\*+)$/i.test(value)) return false;
    return !/(?:^|[^a-z])(?:your|example|placeholder|changeme|redacted|dummy|replace[-_ ]?me|sample)(?:$|[^a-z])/i.test(value);
  })) return true;
  let structured;
  try { structured = JSON.parse(content); } catch { return false; }
  const sensitiveKey = /^(?:api.?key|app.?key|app.?secret|client.?secret|access.?token|refresh.?token|password|webhook.?url|database.?url|service.?role.?key|private.?key|authorization|cookie)$/i;
  const safeValues = new Set(["none", "null", "undefined", "missing", "not_set", "not_present", "redacted", "placeholder", "example", "test", "dummy", "unknown", "unavailable", "n/a"]);
  const isSafePlaceholder = (raw) => {
    if (raw === null || raw === undefined || raw === false || raw === 0) return true;
    if (typeof raw !== "string") return false;
    const value = raw.trim();
    return !value || safeValues.has(value.toLowerCase())
      || /^(?:process\.env(?:\.[A-Z0-9_]+)?|\$\{[^}]+\}|<[^>]+>|\*+)$/i.test(value)
      || /(?:your|example|placeholder|changeme|redacted|dummy|replace[-_ ]?me|sample|not[_ -]?real)/i.test(value);
  };
  const hasSensitiveValue = (value) => {
    if (Array.isArray(value)) return value.some(hasSensitiveValue);
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(([key, child]) => {
      if (sensitiveKey.test(key) && !isSafePlaceholder(child)) {
        if (key.toLowerCase().replace(/[_-]/g, "") === "authorization" && typeof child === "string" && /^[A-Z_ -]+$/.test(child)) return false;
        return true;
      }
      return hasSensitiveValue(child);
    });
  };
  return hasSensitiveValue(structured);
}

function decodeTextAsset(buffer, sourcePath) {
  for (const encoding of ["utf-8", "euc-kr"]) {
    try { return new TextDecoder(encoding, { fatal: true }).decode(buffer); } catch {}
  }
  throw new Error(`${sourcePath}: could not decode as UTF-8 or EUC-KR; refusing to rewrite or publish it.`);
}

function parseCsvRows(content) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') { field += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else field += character;
    } else if (character === '"' && !field) quoted = true;
    else if (character === ",") { row.push(field); field = ""; }
    else if (character === "\n" || character === "\r") {
      if (character === "\r" && content[index + 1] === "\n") index += 1;
      row.push(field); field = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else field += character;
  }
  if (quoted) throw new Error("CSV asset has an unterminated quoted field.");
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function containsCredentialLikeCsv(buffer, sourcePath) {
  const content = decodeTextAsset(buffer, sourcePath);
  if (containsCredentialLikeValue(content)) return true;
  const rows = parseCsvRows(content);
  const sensitiveColumn = /^(?:api.?key|app.?key|app.?secret|client.?secret|access.?token|refresh.?token|password|webhook.?url|database.?url|service.?role.?key|private.?key|authorization|cookie)$/i;
  const safeValues = new Set(["none", "null", "undefined", "missing", "not_set", "not_present", "redacted", "placeholder", "example", "test", "dummy", "unknown", "unavailable", "n/a"]);
  return rows.slice(1).some((row) => rows[0].some((header, index) => sensitiveColumn.test(header.trim()) && row[index]?.trim() && !safeValues.has(row[index].trim().toLowerCase())));
}

function officeXmlEntries(buffer) {
  if (buffer.length > 25_000_000) throw new Error("Office publication asset exceeds the 25 MB safety limit.");
  let eocd = -1;
  for (let offset = Math.max(0, buffer.length - 65_557); offset <= buffer.length - 22; offset += 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) eocd = offset;
  }
  if (eocd < 0) throw new Error("Office publication asset is not a supported ZIP package.");
  const count = buffer.readUInt16LE(eocd + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || centralDirectoryOffset === 0xffffffff) throw new Error("ZIP64 Office packages are not supported by the publication scanner.");
  const xmlEntries = [];
  let cursor = centralDirectoryOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Office package central directory is malformed.");
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name.startsWith("/") || name.split(/[\\/]/).includes("..")) throw new Error("Office publication asset contains an unsafe package path.");
    if (/^(?:xl\/externalLinks\/|word\/embeddings\/|xl\/embeddings\/|.*vbaProject)/i.test(name)) {
      throw new Error(`Office publication asset contains an external or embedded active part: ${name}.`);
    }
    if (name.endsWith("/")) continue;
    if (!/\.xml$|\.rels$/i.test(name)) throw new Error(`Office publication asset contains an unscanned package part: ${name}.`);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > 50_000_000) throw new Error("Office publication asset XML exceeds the 50 MB safety limit.");
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) throw new Error("Office package local file header is malformed.");
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
    if (!data) throw new Error(`Office package uses an unsupported compression method: ${method}.`);
    if (data.length !== uncompressedSize) throw new Error("Office package XML size does not match its directory entry.");
    xmlEntries.push({ name, content: data.toString("utf8") });
  }
  return xmlEntries;
}

function containsOfficeCredentialLikeValue(buffer) {
  const parts = officeXmlEntries(buffer);
  const text = parts.map(({ content }) => decodeHtmlEntities(content.replace(/<[^>]*>/g, " "))).join("\n");
  return containsCredentialLikeValue(text);
}

function isDedicatedLocalOrSecurityDocument(sourcePath, content) {
  const heading = content.match(/^#\s+(.+)$/m)?.[1] ?? "";
  return /(?:^|[-_.\s])(security|authentication|auth|credential|credentials|secret|secrets|environment|env|보안|인증|환경변수)(?:[-_.\s]|$)/i.test(`${basename(sourcePath)} ${heading}`);
}

function decodeHtmlEntities(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
    const normalized = entity.toLowerCase();
    if (normalized === "amp") return "&";
    if (normalized === "lt") return "<";
    if (normalized === "gt") return ">";
    if (normalized === "quot") return "\"";
    if (normalized === "apos") return "'";
    if (normalized === "nbsp") return " ";
    const codePoint = normalized.startsWith("#x") ? Number.parseInt(normalized.slice(2), 16) : Number.parseInt(normalized.slice(1), 10);
    return Number.isFinite(codePoint) && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
  });
}

function parseJsonDocument(content) {
  try {
    const value = JSON.parse(content);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function titleFromContent(content, path) {
  const htmlTitle = content.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]*>/g, "").trim();
  if (htmlTitle) return decodeHtmlEntities(htmlTitle);
  const title = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (title) return title;
  const json = parseJsonDocument(content);
  const jsonTitle = [json?.title, json?.contractVersion, json?.schemaVersion, json?.id].find((value) => typeof value === "string" && value.trim());
  if (jsonTitle) return jsonTitle.trim();
  const name = basename(path, extname(path)).replace(/[-_]/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function descriptionFromContent(content, title, path) {
  const explicit = content.match(/^<!--\s*catalog-description:\s*(.+?)\s*-->$/m)?.[1]?.trim();
  if (explicit) return explicit;
  if (extname(path).toLowerCase() === ".html") {
    const metaDescription = content.match(/<meta\b(?=[^>]*\bname=["']description["'])(?=[^>]*\bcontent=["']([^"']+)["'])[^>]*>/i)?.[1];
    const paragraph = content.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
    const htmlSummary = decodeHtmlEntities((metaDescription ?? paragraph ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
    if (htmlSummary) return htmlSummary.slice(0, 360);
  }
  const json = parseJsonDocument(content);
  if (json) {
    const summary = [json.description, json.summary, json.purpose, json.overview].find((value) => typeof value === "string" && value.trim());
    if (summary) return summary.trim().slice(0, 360);
    const classification = typeof json.classification === "string" ? json.classification.replaceAll("_", " ") : "구조화 문서";
    const identifier = [json.contractVersion, json.schemaVersion, json.id].find((value) => typeof value === "string" && value.trim());
    return `${classification}${identifier ? ` · 계약 ID ${identifier}` : ` · ${title}`}`.slice(0, 360);
  }
  const lines = content.replace(/^---\s*\n[\s\S]*?\n---\s*\n/, "").split(/\r?\n/);
  const paragraph = lines.find((line) => {
    const trimmed = line.trim();
    return trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("|") && !trimmed.startsWith("-") && !trimmed.startsWith("*") && !trimmed.startsWith("`") && !trimmed.startsWith(">") && !trimmed.startsWith("[");
  });
  if (paragraph) return paragraph.replace(/[`*_]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").slice(0, 360);
  const firstListItem = lines.find((line) => /^\s*[-*]\s+\S/.test(line));
  if (firstListItem) return firstListItem.trim().replace(/^[-*]\s+/, "").replace(/[`*_]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").slice(0, 360);
  return `${title} 문서입니다. 세부 내용과 적용 범위는 원문을 확인하세요. (${path})`;
}

function categoryFor(path, rootDocumentCategories) {
  const parts = path.split("/");
  if (parts.length === 1 && rootDocumentCategories.has(path)) return rootDocumentCategories.get(path);
  if (parts[0] === "architecture") return "architecture";
  if (parts[0] === "design") return "architecture";
  if (parts[0] === "development") return "development";
  if (parts[0] === "operations") return "operations";
  if (parts[0] === "references" || parts[0] === "official") return "reference";
  if (parts[0] === "company-analysis") return "company-analysis";
  if (parts[0] === "api") return "api";
  if (parts[0] === "fixtures") return "fixtures";
  return "project-guide";
}

async function collectRootDocumentCategories() {
  const indexes = [
    ["architecture/README.md", "architecture"],
    ["design/README.md", "architecture"],
    ["development/README.md", "development"],
    ["operations/README.md", "operations"],
    ["api/README.md", "api"],
    ["references/README.md", "reference"],
  ];
  const owners = new Map();
  for (const [indexRelativePath, category] of indexes) {
    const indexPath = join(docsRoot, indexRelativePath);
    const content = await readFile(indexPath, "utf8");
    for (const match of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      const rawTarget = match[1].trim().replace(/^<|>$/g, "");
      const target = rawTarget.split(/[?#]/, 1)[0];
      if (!target || /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith("/") || target.startsWith("#")) continue;
      let decodedTarget = target;
      try { decodedTarget = decodeURIComponent(target); } catch {}
      const fullPath = resolve(dirname(indexPath), decodedTarget);
      if (dirname(fullPath) !== docsRoot || ![".md", ".html"].includes(extname(fullPath).toLowerCase())) continue;
      const filename = basename(fullPath);
      const categories = owners.get(filename) ?? [];
      categories.push({ category, indexRelativePath });
      owners.set(filename, categories);
    }
  }
  return owners;
}

function nearestIndexPath(relativePath, eligiblePaths) {
  let directory = dirname(relativePath);
  while (true) {
    const candidate = normalizePath(join(directory, "README.md"));
    if (candidate !== relativePath && eligiblePaths.has(normalizePath(join("docs", candidate)))) return normalizePath(join("docs", candidate));
    if (directory === "." || directory === dirname(directory)) return null;
    directory = dirname(directory);
  }
}

function collectLocalDocumentLinks(content, path, extensions = allowedExtensions) {
  const links = [];
  const targets = [...content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].map((match) => match[1]);
  if (extname(path).toLowerCase() === ".html") {
    targets.push(...[...content.matchAll(/(?:href|src)=["']([^"']+)["']/gi)].map((match) => match[1]));
  }
  for (const rawTarget of targets) {
    const target = rawTarget.trim().split(/[?#]/, 1)[0];
    if (!target || /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith("#") || target.startsWith("/") || !extensions.has(extname(target).toLowerCase())) continue;
    const resolved = normalizePath(relative(root, resolve(docsRoot, dirname(path), target)));
    if (existsSync(join(root, resolved))) links.push(resolved);
  }
  return [...new Set(links)];
}

function collectBrokenLocalLinks(content, fullPath, sourcePath) {
  const broken = [];
  const linkMatches = extname(fullPath).toLowerCase() === ".html"
    ? content.matchAll(/(?:href|src)=["']([^"']+)["']/gi)
    : content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g);
  for (const match of linkMatches) {
    const rawTarget = match[1].trim().replace(/^<|>$/g, "");
    const target = rawTarget.split(/[?#]/, 1)[0];
    if (!target || /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith("#") || target.startsWith("/")) continue;
    let decodedTarget = target;
    try { decodedTarget = decodeURIComponent(target); } catch {}
    const resolvedTarget = resolve(dirname(fullPath), decodedTarget);
    if (existsSync(resolvedTarget)) continue;
    const workspaceRelative = normalizePath(relative(root, resolvedTarget));
    if (publicationPolicy.localOnlyLinkPrefixes?.some((prefix) => workspaceRelative.startsWith(prefix))) continue;
    const line = content.slice(0, match.index).split(/\r?\n/).length;
    broken.push(`${sourcePath}:${line}: local link target does not exist: ${target}`);
  }
  return broken;
}

function publishedTargetForLocalLink(rawTarget, sourcePath, sourceEntries, publishedSourcePaths, rootDocumentOwners, eligiblePaths) {
  const target = rawTarget.trim().replace(/^<|>$/g, "");
  if (!target || /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith("//") || target.startsWith("#") || target.startsWith("/")) return target;
  const suffix = target.match(/[?#].*$/)?.[0] ?? "";
  const targetPath = target.slice(0, target.length - suffix.length);
  let decodedTarget = targetPath;
  try { decodedTarget = decodeURIComponent(targetPath); } catch {}
  const fullTarget = resolve(dirname(join(root, sourcePath)), decodedTarget);
  if (!existsSync(fullTarget)) return null;
  const relativeTarget = normalizePath(relative(root, fullTarget));
  if (relativeTarget.startsWith("docs/")) {
    if (isPublicationExcluded(relativeTarget) || localOnlyOperationalAssets.has(relativeTarget.replace(/^docs\//, ""))) return null;
    const targetEntry = sourceEntries.get(relativeTarget);
    if (targetEntry) return `${targetEntry.url}${suffix}`;
    if (publishedSourcePaths.has(relativeTarget)) {
      const manualPath = relativeTarget.slice("docs/".length).split("/").map(encodeURIComponent).join("/");
      return `/manuals/${manualPath}${suffix}`;
    }
    const docsRelativeTarget = relativeTarget.slice("docs/".length);
    let indexSourcePath = null;
    if (dirname(docsRelativeTarget) === ".") {
      const owner = rootDocumentOwners.get(basename(docsRelativeTarget))?.[0];
      if (owner) indexSourcePath = normalizePath(join("docs", owner.indexRelativePath));
    } else {
      indexSourcePath = nearestIndexPath(docsRelativeTarget, eligiblePaths);
    }
    const indexEntry = indexSourcePath ? sourceEntries.get(indexSourcePath) : null;
    return indexEntry && indexSourcePath !== sourcePath ? `${indexEntry.url}${suffix}` : null;
  }
  if (relativeTarget.startsWith("public/")) {
    return `/${relativeTarget.slice("public/".length).split("/").map(encodeURIComponent).join("/")}${suffix}`;
  }
  return null;
}

function renderPublishedMarkdown(content, sourcePath, sourceEntries, publishedSourcePaths, rootDocumentOwners, eligiblePaths) {
  return content.replace(/(!?\[[^\]]*\])\(([^)]+)\)/g, (whole, label, rawDestination) => {
    const destination = rawDestination.trim();
    const match = destination.match(/^(<[^>]+>|\S+)([\s\S]*)$/);
    if (!match) return whole;
    const mappedTarget = publishedTargetForLocalLink(match[1], sourcePath, sourceEntries, publishedSourcePaths, rootDocumentOwners, eligiblePaths);
    if (mappedTarget === match[1]) return whole;
    if (mappedTarget === null) {
      return label.startsWith("!") ? label.slice(1).replace(/^\[|\]$/g, "") : label;
    }
    return `${label}(${mappedTarget}${match[2]})`;
  });
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = join(directory, entry.name);
    const relativePath = normalizePath(relative(docsRoot, fullPath));
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name) || isPublicationExcluded(normalizePath(relative(root, fullPath)), true)) continue;
      files.push(...await walk(fullPath));
      continue;
    }
    if (isPublicationExcluded(normalizePath(relative(root, fullPath)))) continue;
    if (!entry.isFile() || !allowedExtensions.has(extname(entry.name).toLowerCase())) continue;
    if (excludedFiles.has(entry.name) || entry.name.toLowerCase().includes("template")) continue;
    const localOnlyRssRecord = relativePath.startsWith("company-analysis/rss/") && entry.name !== "README.md";
    if (localOnlyRssRecord) continue;
    const managedEventReview = relativePath.startsWith("operations/us-smallcap-event-review-");
    const datedOperationsReport = relativePath.startsWith("operations/") && [".md", ".html"].includes(extname(entry.name).toLowerCase());
    const datedCompanyAnalysis = relativePath.startsWith("company-analysis/") && !relativePath.startsWith("company-analysis/rss/") && [".md", ".html"].includes(extname(entry.name).toLowerCase());
    if (entry.name.match(/(?:^|\D)20\d{2}[-_]?(?:0[1-9]|1[0-2])[-_]?(?:0[1-9]|[12]\d|3[01])(?:\D|$)/) && !managedEventReview && !datedOperationsReport && !datedCompanyAnalysis && !/runbook|design|standard|schema|template/i.test(entry.name)) continue;
    if (extname(entry.name).toLowerCase() === ".json" && !/(?:schema|template|route-inventory)/i.test(entry.name) && !relativePath.startsWith("fixtures/")) continue;
    const details = await stat(fullPath);
    const requiredLargeOperationsReport = relativePath === "operations/public-daily-export-performance-report.md";
    if (details.size > 452_000 && !requiredLargeOperationsReport) continue;
    files.push({ fullPath, relativePath });
  }
  return files;
}

async function collectPublishableMarkdownHtml(directory = docsRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = join(directory, entry.name);
    const sourcePath = normalizePath(relative(root, fullPath));
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name) || isPublicationExcluded(sourcePath, true)) continue;
      files.push(...await collectPublishableMarkdownHtml(fullPath));
      continue;
    }
    if (!entry.isFile() || ![".md", ".html"].includes(extname(entry.name).toLowerCase())) continue;
    if (!isPublicationExcluded(sourcePath)) files.push(sourcePath);
  }
  return files;
}

async function collectPublishableManualSources(catalogDocuments) {
  const markdownHtmlPaths = await collectPublishableMarkdownHtml();
  const structuredPaths = await collectPublishableDataAssets();
  const officeAssetPaths = publicationPolicy.manualAssets.map((asset) => asset.path);
  return [...new Set([...markdownHtmlPaths, ...structuredPaths, ...officeAssetPaths])].sort((a, b) => a.localeCompare(b, "en"));
}

async function collectPublishableDataAssets(directory = docsRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = join(directory, entry.name);
    const sourcePath = normalizePath(relative(root, fullPath));
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name) || isPublicationExcluded(sourcePath, true)) continue;
      files.push(...await collectPublishableDataAssets(fullPath));
    } else if (entry.isFile() && [".json", ".csv"].includes(extname(entry.name).toLowerCase())
      && !isPublicationExcluded(sourcePath) && !localOnlyOperationalAssets.has(sourcePath.replace(/^docs\//, ""))) {
      const details = await stat(fullPath);
      if (details.size > 25_000_000) throw new Error(`${sourcePath}: data asset exceeds the 25 MB publication limit; explicitly classify it before publication.`);
      files.push(sourcePath);
    }
  }
  return files;
}

async function collectOfficeSourcePaths(directory = docsRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = join(directory, entry.name);
    const sourcePath = normalizePath(relative(root, fullPath));
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name) || isPublicationExcluded(sourcePath, true)) continue;
      files.push(...await collectOfficeSourcePaths(fullPath));
    } else if (entry.isFile() && [".docx", ".xlsx"].includes(extname(entry.name).toLowerCase())) {
      files.push(sourcePath);
    }
  }
  return files;
}

async function walkLinkedDocumentSources(directory = docsRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "scratch" || entry.name === "__pycache__") continue;
      files.push(...await walkLinkedDocumentSources(fullPath));
      continue;
    }
    if (entry.isFile() && [".md", ".html"].includes(extname(entry.name).toLowerCase())) files.push(fullPath);
  }
  return files;
}

async function walkPublishedManuals(directory = manualsRoot) {
  if (!existsSync(directory)) return [];
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walkPublishedManuals(fullPath));
    else if (entry.isFile()) files.push(fullPath);
  }
  return files;
}

async function collectPublicCompanyAnalysisMarkdown(directory = join(docsRoot, "company-analysis")) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name)) continue;
      files.push(...await collectPublicCompanyAnalysisMarkdown(fullPath));
      continue;
    }
    if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".md") continue;
    if (isPublicationExcluded(normalizePath(relative(root, fullPath)))) continue;
    if (entry.name.toLowerCase().includes("template")) continue;
    const rssReadme = normalizePath(relative(docsRoot, fullPath)) === "company-analysis/rss/README.md";
    if (normalizePath(relative(docsRoot, fullPath)).startsWith("company-analysis/rss/") && !rssReadme) continue;
    if ((await stat(fullPath)).size > 300_000) continue;
    files.push(normalizePath(relative(root, fullPath)));
  }
  return files;
}

async function collectPublicOperationsDocuments(directory = join(docsRoot, "operations")) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name)) continue;
      files.push(...await collectPublicOperationsDocuments(fullPath));
      continue;
    }
    if (!entry.isFile() || ![".md", ".html"].includes(extname(entry.name).toLowerCase())) continue;
    if (isPublicationExcluded(normalizePath(relative(root, fullPath)))) continue;
    if (entry.name.toLowerCase().includes("template")) continue;
    if ((await stat(fullPath)).size > 300_000 && normalizePath(relative(root, fullPath)) !== "docs/operations/public-daily-export-performance-report.md") continue;
    files.push(normalizePath(relative(root, fullPath)));
  }
  return files;
}

async function collectPublicHtmlDocuments(directory = docsRoot) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name)) continue;
      files.push(...await collectPublicHtmlDocuments(fullPath));
      continue;
    }
    if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".html") continue;
    if (isPublicationExcluded(normalizePath(relative(root, fullPath)))) continue;
    const relativePath = normalizePath(relative(docsRoot, fullPath));
    if (relativePath.startsWith("company-analysis/rss/") || entry.name.toLowerCase().includes("template")) continue;
    if ((await stat(fullPath)).size > 300_000) continue;
    files.push(normalizePath(relative(root, fullPath)));
  }
  return files;
}

async function collectPublicFixtureJson(directory = join(docsRoot, "fixtures")) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name)) continue;
      files.push(...await collectPublicFixtureJson(fullPath));
      continue;
    }
    if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".json") continue;
    if (isPublicationExcluded(normalizePath(relative(root, fullPath)))) continue;
    if ((await stat(fullPath)).size > 300_000) continue;
    files.push(normalizePath(relative(root, fullPath)));
  }
  return files;
}

async function collectOperationalCsvFiles(directory = join(docsRoot, "operations")) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (excludedSegments.has(entry.name)) continue;
      files.push(...await collectOperationalCsvFiles(fullPath));
      continue;
    }
    if (entry.isFile() && extname(entry.name).toLowerCase() === ".csv") files.push(normalizePath(relative(root, fullPath)));
  }
  return files;
}

async function buildCatalog() {
  const files = await walk(docsRoot);
  const linkedDocumentSources = await walkLinkedDocumentSources();
  const rootDocumentOwners = await collectRootDocumentCategories();
  const rootDocumentCategories = new Map([...rootDocumentOwners].map(([filename, owners]) => [filename, owners[0].category]));
  const rootDocumentIndexes = new Map([...rootDocumentOwners].map(([filename, owners]) => [filename, normalizePath(join("docs", owners[0].indexRelativePath))]));
  const brokenLinks = [];
  const indexIssues = [];
  const rootDocuments = (await readdir(docsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && [".md", ".html"].includes(extname(entry.name).toLowerCase()) && entry.name !== "README.md")
    .map((entry) => entry.name);
  for (const filename of rootDocuments) {
    const owners = rootDocumentOwners.get(filename) ?? [];
    if (owners.length !== 1) indexIssues.push(`Root document ${filename} must have exactly one owning category index; found ${owners.length}${owners.length ? ` (${owners.map((owner) => owner.category).join(", ")})` : ""}.`);
  }
  for (const item of publicationPolicy.excludedPaths) {
    if (!item.reason?.trim()) indexIssues.push(`Publication exclusion ${item.path} must have a reason.`);
    if (item.match === "exact" && !existsSync(join(root, item.path))) indexIssues.push(`Publication exclusion no longer matches a file: ${item.path}.`);
  }
  const officeSourcePaths = await collectOfficeSourcePaths();
  const includedOfficePaths = new Set(publicationPolicy.manualAssets.map((asset) => asset.path));
  for (const sourcePath of officeSourcePaths) {
    if (!includedOfficePaths.has(sourcePath) && !isPublicationExcluded(sourcePath)) indexIssues.push(`${sourcePath}: Office document must be reviewed and explicitly included or excluded by publication policy.`);
  }
  for (const asset of publicationPolicy.manualAssets) {
    if (!asset.reason?.trim()) indexIssues.push(`Publication asset ${asset.path} must have a reason.`);
    if (!/\.xlsx$/i.test(asset.path) || !existsSync(join(root, asset.path))) indexIssues.push(`Publication asset must be an existing, reviewable XLSX: ${asset.path}.`);
    else {
      const content = await readFile(join(root, asset.path));
      try {
        if (containsOfficeCredentialLikeValue(content)) indexIssues.push(`${asset.path}: credential-shaped content cannot enter the public documentation publication.`);
      } catch (error) {
        indexIssues.push(`${asset.path}: office document security scan failed: ${error.message}`);
      }
    }
    const ownerIndex = normalizePath(join(docsRoot, dirname(asset.path.replace(/^docs\//, "")), "README.md"));
    if (!existsSync(ownerIndex) || !collectLocalDocumentLinks(await readFile(ownerIndex, "utf8"), normalizePath(relative(docsRoot, ownerIndex)), linkableAssetExtensions).includes(asset.path)) {
      indexIssues.push(`${asset.path}: reviewed Office reference must be linked from its owner README.`);
    }
  }
  for (const fullPath of linkedDocumentSources) {
    const content = await readFile(fullPath, "utf8");
    const relativePath = normalizePath(relative(docsRoot, fullPath));
    const sourcePath = normalizePath(relative(root, fullPath));
    if ([".md", ".html"].includes(extname(fullPath).toLowerCase()) && !isPublicationExcluded(sourcePath)) {
      if (isDedicatedLocalOrSecurityDocument(sourcePath, content)) indexIssues.push(`${sourcePath}: local-only or dedicated security/auth documents must be excluded by publication policy.`);
      if (containsCredentialLikeValue(content)) indexIssues.push(`${sourcePath}: credential-shaped content cannot enter the public documentation publication.`);
    }
    brokenLinks.push(...collectBrokenLocalLinks(content, fullPath, `docs/${relativePath}`));
  }
  const eligiblePaths = new Set(files.map((file) => normalizePath(relative(root, file.fullPath))));
  const publishableDataAssetPaths = await collectPublishableDataAssets();
  const referencedDataAssetPaths = new Set();
  for (const fullPath of linkedDocumentSources) {
    const sourcePath = normalizePath(relative(root, fullPath));
    if (isPublicationExcluded(sourcePath)) continue;
    const relativePath = normalizePath(relative(docsRoot, fullPath));
    const content = await readFile(fullPath, "utf8");
    for (const target of collectLocalDocumentLinks(content, relativePath, linkableAssetExtensions)) referencedDataAssetPaths.add(target);
  }
  for (const sourcePath of publishableDataAssetPaths) {
    const fullPath = join(root, sourcePath);
    const extension = extname(sourcePath).toLowerCase();
    const content = await readFile(fullPath);
    if (extension === ".json") {
      try { JSON.parse(decodeTextAsset(content, sourcePath)); }
      catch { indexIssues.push(`${sourcePath}: published JSON data asset is invalid.`); }
      if (containsCredentialLikeValue(decodeTextAsset(content, sourcePath))) indexIssues.push(`${sourcePath}: credential-shaped content cannot enter the public documentation publication.`);
      if (!eligiblePaths.has(sourcePath) && !referencedDataAssetPaths.has(sourcePath)) indexIssues.push(`${sourcePath}: unsearchable JSON data asset is not linked from a public document or index.`);
    } else {
      if (containsCredentialLikeCsv(content, sourcePath)) indexIssues.push(`${sourcePath}: credential-shaped content cannot enter the public documentation publication.`);
      if (!referencedDataAssetPaths.has(sourcePath)) indexIssues.push(`${sourcePath}: CSV data asset is not linked from a public document or index.`);
    }
  }
  for (const fullPath of linkedDocumentSources) {
    if ((await stat(fullPath)).size <= 300_000) continue;
    const sourcePath = normalizePath(relative(root, fullPath));
    if (sourcePath.startsWith("docs/company-analysis/rss/") || sourcePath.startsWith("docs/operations/debug-history/") || basename(fullPath).toLowerCase().includes("template")) continue;
    const relativePath = normalizePath(relative(docsRoot, fullPath));
    const indexSourcePath = nearestIndexPath(relativePath, eligiblePaths);
    if (!indexSourcePath) {
      indexIssues.push(`${sourcePath}: oversized Markdown has no indexed owner README.`);
      continue;
    }
    const indexRelativePath = indexSourcePath.replace(/^docs\//, "");
    const indexContent = await readFile(join(docsRoot, indexRelativePath), "utf8");
    const links = new Set(collectLocalDocumentLinks(indexContent, indexRelativePath));
    if (!links.has(sourcePath)) indexIssues.push(`${sourcePath}: oversized Markdown is not linked from its nearest owner index ${indexSourcePath}.`);
  }
  const entries = [];
  for (const file of files) {
    const content = await readFile(file.fullPath, "utf8");
    const path = file.relativePath;
    const title = titleFromContent(content, path);
    const relatedPaths = collectLocalDocumentLinks(content, path).filter((related) => eligiblePaths.has(related)).slice(0, maxRelatedDocuments);
    const indexSourcePath = rootDocumentIndexes.get(path) ?? nearestIndexPath(path, eligiblePaths);
    entries.push({
      id: documentIdFromPath(path),
      title,
      category: categoryFor(path, rootDocumentCategories),
      format: extname(path).slice(1).toLowerCase(),
      description: descriptionFromContent(content, title, path).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
      url: `/manuals/${path.split("/").map(encodeURIComponent).join("/")}`,
      indexUrl: indexSourcePath ? `/manuals/${indexSourcePath.replace(/^docs\//, "").split("/").map(encodeURIComponent).join("/")}` : null,
      relatedPaths,
      sourcePath: `docs/${path}`,
    });
  }
  entries.sort((a, b) => a.category.localeCompare(b.category, "en") || a.sourcePath.localeCompare(b.sourcePath, "en"));
  const entriesByPath = new Map(entries.map((entry) => [entry.sourcePath, entry]));
  for (const entry of entries) {
    entry.related = entry.relatedPaths.flatMap((path) => {
      const related = entriesByPath.get(path);
      return related ? [{ title: related.title, url: related.url, sourcePath: related.sourcePath }] : [];
    });
  }
  const categories = [
    { id: "architecture", title: "아키텍처·기능 설계", description: "시스템 구조, 모듈 책임과 기능별 설계" },
    { id: "development", title: "개발 규칙", description: "구현·테스트·마이그레이션 및 전달 기준" },
    { id: "operations", title: "운영·장애 대응", description: "배포·스케줄·데이터 갱신·분석 runbook" },
    { id: "api", title: "API 문서", description: "API 호출 계약과 외부 공식 문서" },
    { id: "reference", title: "공식 자료·참고", description: "KIS, SEC, DART 등 원문 및 출처 기록" },
    { id: "company-analysis", title: "기업 분석", description: "기업별 분석과 티커·사건 인덱스" },
    { id: "fixtures", title: "검증 fixture·합성 계약", description: "재현 가능한 acceptance 입력, golden vector, JSON Schema 및 출처 명시 fixture" },
    { id: "project-guide", title: "프로젝트 안내·현황", description: "문서 인덱스, 시스템 기준과 프로젝트별 지침" },
  ];
  return { brokenLinks, indexIssues, catalog: {
    schemaVersion: "stockman-document-catalog.v1",
    entrypoint: "/llms.txt",
    searchEndpoint: "/api/public/document-catalog",
    apiManual: "/api/public/api-manual",
    fullCatalog: "/document-catalog.json",
    documentationIndex: "/manuals/README.md",
    usage: {
      strategy: "Search the document endpoint by q and category first. Fetch only selected document URLs. Use the full catalog for broad discovery rather than loading it for every task.",
      documentQuery: "GET /api/public/document-catalog?q=keyword&category=operations&limit=10",
      fixtureQuery: "GET /api/public/document-catalog?q=contract-id&category=fixtures&limit=10",
      apiQuery: "GET /api/public/api-manual?q=keyword&category=screeners&limit=10",
      responseFields: ["id", "title", "category", "format", "description", "url", "indexUrl", "related", "relatedPaths", "sourcePath"],
      relatedLimit: maxRelatedDocuments,
      pagination: "Use cursor from the previous response to fetch the next page. Search q and category are preserved in the cursor scope.",
    },
    categories,
    documentCount: entries.length,
    documents: entries,
  } };
}

const mode = process.argv[2] ?? "check";
const { catalog, brokenLinks, indexIssues } = await buildCatalog();
const failures = [];
failures.push(...brokenLinks);
failures.push(...indexIssues);
const linkedDescriptionProbe = descriptionFromContent("Summary [linked label](./target.md) remains readable.", "Probe", "probe.md");
if (linkedDescriptionProbe !== "Summary linked label remains readable.") failures.push("Markdown links in catalog summaries must preserve their link text.");
if (!containsCredentialLikeValue(JSON.stringify({ credentials: { clientSecret: "q7Jw8fQ3VmL2p9Rt" } }))) failures.push("Structured credential scanning must reject a non-placeholder client secret.");
if (containsCredentialLikeValue(JSON.stringify({ apiKey: "<API_KEY>", authorization: "REQUIRED" }))) failures.push("Structured credential scanning must allow documented placeholders and authorization states.");
const tokenPatternProbes = [
  ["ghp_" + "A".repeat(24), "GitHub personal access token"],
  ["github_pat_" + "A".repeat(24), "GitHub fine-grained token"],
  ["AKIA" + "A".repeat(16), "AWS access key ID"],
  ["ASIA" + "A".repeat(16), "AWS temporary access key ID"],
  ["AIza" + "A".repeat(35), "Google Cloud API key"],
  ["sk_live_" + "A".repeat(20), "Stripe secret key"],
  ["xoxb-" + "A".repeat(20), "Slack bot token"],
  ["123456789:" + "A".repeat(35), "Telegram bot token"],
];
for (const [probe, label] of tokenPatternProbes) {
  if (!containsCredentialLikeValue(`Documentation text with a standalone ${probe} value.`)) failures.push(`Credential scanning must reject a standalone ${label} format.`);
}
if (containsCredentialLikeValue("ghp_<TOKEN> github_pat_<TOKEN> AKIA<ACCESS_KEY_ID> sk_live_<SECRET_KEY>")) failures.push("Credential scanning must allow visibly redacted provider token placeholders.");
if (documentIdFromPath("operations/sample-report.html") !== "operations-sample-report") failures.push("Document IDs must omit the supported source extension consistently, including HTML.");
const htmlTitleProbe = "<html><head><title>Catalog HTML title</title></head><body><p>HTML summary &amp; context.</p></body></html>";
if (titleFromContent(htmlTitleProbe, "probe.html") !== "Catalog HTML title" || descriptionFromContent(htmlTitleProbe, "Catalog HTML title", "probe.html") !== "HTML summary & context.") failures.push("Standalone HTML catalog entries must use the HTML title and summary.");
const expectedCompanyAnalysisPaths = await collectPublicCompanyAnalysisMarkdown();
const catalogSourcePaths = new Set(catalog.documents.map((document) => document.sourcePath));
const missingCompanyAnalysisPaths = expectedCompanyAnalysisPaths.filter((sourcePath) => !catalogSourcePaths.has(sourcePath));
if (missingCompanyAnalysisPaths.length) failures.push(`Public company-analysis Markdown is missing from the catalog: ${missingCompanyAnalysisPaths.join(", ")}.`);
const expectedOperationsPaths = await collectPublicOperationsDocuments();
const missingOperationsPaths = expectedOperationsPaths.filter((sourcePath) => !catalogSourcePaths.has(sourcePath));
if (missingOperationsPaths.length) failures.push(`Public operations documents are missing from the catalog: ${missingOperationsPaths.join(", ")}.`);
const expectedHtmlPaths = await collectPublicHtmlDocuments();
const missingHtmlPaths = expectedHtmlPaths.filter((sourcePath) => !catalogSourcePaths.has(sourcePath));
if (missingHtmlPaths.length) failures.push(`Public HTML documents are missing from the catalog: ${missingHtmlPaths.join(", ")}.`);
const expectedFixturePaths = await collectPublicFixtureJson();
const missingFixturePaths = expectedFixturePaths.filter((sourcePath) => !catalogSourcePaths.has(sourcePath));
if (missingFixturePaths.length) failures.push(`Fixture JSON is missing from the catalog: ${missingFixturePaths.join(", ")}.`);
const operationalCsvPaths = await collectOperationalCsvFiles();
const linkedCsvPaths = new Set();
for (const fullPath of await walkLinkedDocumentSources()) {
  const content = await readFile(fullPath, "utf8");
  const relativePath = normalizePath(relative(docsRoot, fullPath));
  for (const linkedPath of collectLocalDocumentLinks(content, relativePath, linkableAssetExtensions)) {
    if (linkedPath.toLowerCase().endsWith(".csv")) linkedCsvPaths.add(linkedPath);
  }
}
const unownedOperationalCsvPaths = operationalCsvPaths.filter((sourcePath) => !linkedCsvPaths.has(sourcePath) && !localOnlyOperationalAssets.has(sourcePath.replace(/^docs\//, "")));
if (unownedOperationalCsvPaths.length) failures.push(`Operational CSV files must be linked from a report or explicitly marked local-only: ${unownedOperationalCsvPaths.join(", ")}.`);
if (catalog.documents.length < 50) failures.push(`Expected at least 50 tracked documents; found ${catalog.documents.length}.`);
if (!catalog.documents.some((document) => document.sourcePath === "docs/operations/public-daily-export-performance-report.md")) failures.push("docs/operations/public-daily-export-performance-report.md must remain in the document catalog.");
const ids = catalog.documents.map((document) => document.id);
if (ids.some((id, index) => ids.indexOf(id) !== index)) failures.push("Document IDs are not unique.");
const titles = catalog.documents.map((document) => document.title);
const duplicateTitles = titles.filter((title, index) => titles.indexOf(title) !== index);
if (duplicateTitles.length) failures.push(`Document titles are not unique: ${[...new Set(duplicateTitles)].join(", ")}.`);
const oversizedRelatedLists = catalog.documents.filter((document) => document.relatedPaths.length > maxRelatedDocuments);
if (oversizedRelatedLists.length) failures.push(`Related document lists exceed ${maxRelatedDocuments}: ${oversizedRelatedLists.map((document) => document.sourcePath).join(", ")}.`);
const publicRssRecords = catalog.documents.filter((document) => document.sourcePath.startsWith("docs/company-analysis/rss/") && !document.sourcePath.endsWith("/README.md"));
if (publicRssRecords.length) failures.push(`Local-only RSS analysis records must not enter the public catalog: ${publicRssRecords.map((document) => document.sourcePath).join(", ")}.`);
const localDebugHistoryRecords = catalog.documents.filter((document) => document.sourcePath.startsWith("docs/operations/debug-history/"));
if (localDebugHistoryRecords.length) failures.push(`Local-only operational debug history must not enter the public catalog: ${localDebugHistoryRecords.map((document) => document.sourcePath).join(", ")}.`);
for (const document of catalog.documents) {
  if (!document.description || document.description.length > 360) failures.push(`${document.sourcePath}: missing or oversized description.`);
  if (document.description === `${document.title} 문서입니다. 세부 내용과 적용 범위는 원문을 확인하세요. (${document.sourcePath.replace(/^docs\//, "")})`) failures.push(`${document.sourcePath}: catalog description needs a useful first paragraph, list item, or catalog-description override.`);
  if (!existsSync(join(root, document.sourcePath))) failures.push(`${document.sourcePath}: source file is missing.`);
  if (document.sourcePath !== "docs/README.md" && !document.indexUrl) failures.push(`${document.sourcePath}: owning index URL is missing.`);
  if (document.indexUrl && !catalog.documents.some((candidate) => candidate.url === document.indexUrl)) failures.push(`${document.sourcePath}: index URL ${document.indexUrl} is not indexed.`);
  for (const related of document.related) if (!catalog.documents.some((candidate) => candidate.sourcePath === related.sourcePath && candidate.url === related.url)) failures.push(`${document.sourcePath}: related document ${related.sourcePath} is not indexed.`);
}
for (const [requiredPath, requiredText] of [
  [docsIndexPath, "/document-catalog.json"],
  [apiReferencePath, "/document-catalog.json"],
  [llmsPath, "/document-catalog.json"],
]) {
  const body = await readFile(requiredPath, "utf8");
  if (!body.includes(requiredText)) failures.push(`${normalizePath(relative(root, requiredPath))}: must link to ${requiredText}.`);
}
if (mode === "write") {
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
  let previousPaths = [];
  try {
    const previous = JSON.parse(await readFile(catalogPath, "utf8"));
    previousPaths = (previous.documents ?? []).map((document) => document.sourcePath).filter((path) => typeof path === "string");
  } catch {}
  const publishableManualSources = await collectPublishableManualSources(catalog.documents);
  const publishableSourcePaths = new Set(publishableManualSources);
  const expectedPublishedPaths = new Set(publishableManualSources.map((sourcePath) => resolve(manualsRoot, sourcePath.replace(/^docs[\\/]/, ""))));
  for (const sourcePath of previousPaths) {
    if (publishableSourcePaths.has(sourcePath)) continue;
    const relativePath = sourcePath.replace(/^docs[\\/]/, "");
    const target = resolve(manualsRoot, relativePath);
    if (!target.startsWith(`${manualsRoot}${sep}`)) continue;
    try { await unlink(target); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  for (const target of await walkPublishedManuals()) {
    if (!expectedPublishedPaths.has(resolve(target))) await unlink(target);
  }
  const sourceEntries = new Map(catalog.documents.map((document) => [document.sourcePath, document]));
  const eligiblePaths = new Set(catalog.documents.map((document) => document.sourcePath));
  const rootDocumentOwners = await collectRootDocumentCategories();
  for (const sourcePath of publishableManualSources) {
    const relativePath = sourcePath.replace(/^docs[\\/]/, "");
    const target = join(manualsRoot, relativePath);
    await mkdir(dirname(target), { recursive: true });
    const extension = extname(sourcePath).toLowerCase();
    const sourceContent = await readFile(join(root, sourcePath), preservedBinaryExtensions.has(extension) ? undefined : "utf8");
    const content = extension === ".md"
      ? renderPublishedMarkdown(sourceContent, sourcePath, sourceEntries, publishableSourcePaths, rootDocumentOwners, eligiblePaths)
      : sourceContent;
    let existingContent = null;
    try { existingContent = await readFile(target, preservedBinaryExtensions.has(extension) ? undefined : "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    const matches = Buffer.isBuffer(content) ? Buffer.isBuffer(existingContent) && existingContent.equals(content) : existingContent === content;
    if (!matches) await writeFile(target, content, Buffer.isBuffer(content) ? undefined : "utf8");
  }
  const catalogContent = `${JSON.stringify(catalog, null, 2)}\n`;
  let existingCatalogContent = null;
  try { existingCatalogContent = await readFile(catalogPath, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (existingCatalogContent !== catalogContent) await writeFile(catalogPath, catalogContent, "utf8");
  console.log(`Wrote ${catalog.documents.length} searchable documents across ${catalog.categories.length} categories and published ${publishableManualSources.length} documentation files under public/manuals/.`);
  process.exit(0);
}
if (mode !== "check") {
  console.error("Usage: node docs/api/document-catalog.mjs [write|check]");
  process.exit(2);
}
let current;
try {
  current = JSON.parse(await readFile(catalogPath, "utf8"));
} catch (error) {
  failures.push(`public/document-catalog.json is missing or invalid; run npm run docs:catalog:generate (${error.message}).`);
}
if (current && JSON.stringify(current) !== JSON.stringify(catalog)) failures.push("public/document-catalog.json is stale; run npm run docs:catalog:generate and review the changes.");
const sourceEntries = new Map(catalog.documents.map((entry) => [entry.sourcePath, entry]));
const rootDocumentOwners = await collectRootDocumentCategories();
const eligiblePaths = new Set(catalog.documents.map((entry) => entry.sourcePath));
const publishableManualSources = await collectPublishableManualSources(catalog.documents);
const publishableSourcePaths = new Set(publishableManualSources);
const expectedPublishedPaths = new Set(publishableManualSources.map((sourcePath) => resolve(manualsRoot, sourcePath.replace(/^docs[\\/]/, ""))));
for (const sourcePath of publishableManualSources) {
  const publishedPath = join(manualsRoot, sourcePath.replace(/^docs[\\/]/, ""));
  if (!existsSync(publishedPath)) failures.push(`${sourcePath}: published manual is missing at ${normalizePath(relative(root, publishedPath))}.`);
  else {
    const extension = extname(sourcePath).toLowerCase();
    const sourceContent = await readFile(join(root, sourcePath), preservedBinaryExtensions.has(extension) ? undefined : "utf8");
    const expectedPublishedContent = extension === ".md"
      ? renderPublishedMarkdown(sourceContent, sourcePath, sourceEntries, publishableSourcePaths, rootDocumentOwners, eligiblePaths)
      : sourceContent;
    const publishedContent = await readFile(publishedPath, preservedBinaryExtensions.has(extension) ? undefined : "utf8");
    const matches = Buffer.isBuffer(expectedPublishedContent) ? Buffer.isBuffer(publishedContent) && publishedContent.equals(expectedPublishedContent) : publishedContent === expectedPublishedContent;
    if (!matches) failures.push(`${sourcePath}: published manual is stale.`);
    if (!Buffer.isBuffer(publishedContent)) failures.push(...collectBrokenLocalLinks(publishedContent, publishedPath, normalizePath(relative(root, publishedPath))));
  }
}
for (const publishedPath of await walkPublishedManuals()) {
  if (!expectedPublishedPaths.has(resolve(publishedPath))) failures.push(`Unindexed file exists in the public manuals directory: ${normalizePath(relative(root, publishedPath))}.`);
}
for (const item of publicationPolicy.excludedPaths.filter((entry) => entry.match === "exact")) {
  const relativeManualPath = item.path.replace(/^docs[\\/]/, "");
  if (catalogSourcePaths.has(item.path)) failures.push(`Explicitly excluded document entered the public catalog: ${item.path}.`);
  const publishedPath = join(manualsRoot, relativeManualPath);
  if (existsSync(publishedPath)) failures.push(`Explicitly excluded document is present in public manuals: ${normalizePath(relative(root, publishedPath))}.`);
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Document catalog OK (${catalog.documents.length} documents, ${catalog.categories.length} categories).`);
