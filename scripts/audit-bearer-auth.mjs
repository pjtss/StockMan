import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const invalidBearerWhitespace = String.raw`Bearer\\s`;

export function findDoubleEscapedBearerParsers(files) {
  return files
    .filter(({ content }) => content.includes(invalidBearerWhitespace))
    .map(({ file }) => file);
}

const REQUIRED_CRON_AUTH_ROUTES = new Set([
  "health-probe-snapshot/route.ts",
  "us-minute-obv-adl/route.ts",
  "us-obv-divergence-snapshot/route.ts",
]);

export function findRequiredCronRoutesMissingAuthentication(files) {
  return files
    .filter(({ file, content }) => /(?:^|[/\\])cron[/\\](.+)$/i.test(file)
      && REQUIRED_CRON_AUTH_ROUTES.has(file.replaceAll("\\", "/").split("cron/").at(-1))
      && !/isCronRequestAuthorized/.test(content))
    .map(({ file }) => file);
}

export function findDebugRoutesMissingAuthentication(files) {
  return files
    .filter(({ file, content }) => /(?:^|[/\\])debug(?:[/\\]|$)/i.test(file)
      && !/isCronRequestAuthorized|requireAdminSession|requireUserSession/.test(content))
    .map(({ file }) => file);
}

function collectApiRoutes(directory, root = directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectApiRoutes(fullPath, root);
    if (!entry.isFile() || !/^route\.[cm]?[jt]sx?$/.test(entry.name)) return [];
    return [{ file: path.relative(root, fullPath), content: readFileSync(fullPath, "utf8") }];
  });
}

export function auditBearerAuth(root = process.cwd()) {
  const routes = collectApiRoutes(path.join(root, "app", "api"));
  const invalid = findDoubleEscapedBearerParsers(routes);
  const cronRoutesMissingAuthentication = findRequiredCronRoutesMissingAuthentication(routes);
  const unauthenticatedDebugRoutes = findDebugRoutesMissingAuthentication(routes);
  if (invalid.length) {
    console.error(`Invalid double-escaped Bearer whitespace parser:\n${invalid.map((file) => `- ${file}`).join("\n")}`);
    return false;
  }
  if (cronRoutesMissingAuthentication.length) {
    console.error(`Internal cron write/refresh routes must require cron authentication:\n${cronRoutesMissingAuthentication.map((file) => `- ${file}`).join("\n")}`);
    return false;
  }
  if (unauthenticatedDebugRoutes.length) {
    console.error(`Debug routes must require cron authentication or an admin session:\n${unauthenticatedDebugRoutes.map((file) => `- ${file}`).join("\n")}`);
    return false;
  }
  console.log(`Auth source audit OK (${routes.length} API routes; required cron write/refresh routes and debug routes are protected).`);
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!auditBearerAuth()) process.exitCode = 1;
}
