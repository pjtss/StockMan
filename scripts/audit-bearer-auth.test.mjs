import { describe, expect, it } from "vitest";
import { findDoubleEscapedBearerParsers, findCronRoutesStillRequiringAuthentication, findDebugRoutesMissingAuthentication } from "./audit-bearer-auth.mjs";

describe("Bearer parser source audit", () => {
  it("flags a regex that matches a literal backslash-s instead of whitespace", () => {
    expect(findDoubleEscapedBearerParsers([
      { file: "bad/route.ts", content: String.raw`replace(/^Bearer\\s+/i, "")` },
    ])).toEqual(["bad/route.ts"]);
  });

  it("allows the whitespace regex used by valid Bearer parsers", () => {
    expect(findDoubleEscapedBearerParsers([
      { file: "good/route.ts", content: String.raw`replace(/^Bearer\s+/i, "")` },
    ])).toEqual([]);
  });

  it("rejects caller authentication in cron endpoints", () => {
    expect(findCronRoutesStillRequiringAuthentication([
      { file: "cron/new/route.ts", content: 'if (request.headers.get("x-cron-secret") === process.env.CRON_SECRET) {}' },
      { file: "cron/old/route.ts", content: 'if (isCronRequestAuthorized(request)) {}' },
      { file: "cron/open/route.ts", content: "export async function POST() {}" },
      { file: "public/route.ts", content: 'request.headers.get("authorization")' },
    ])).toEqual(["cron/new/route.ts", "cron/old/route.ts"]);
  });

  it("requires authentication in internal debug endpoints", () => {
    expect(findDebugRoutesMissingAuthentication([
      { file: "debug/status/route.ts", content: "export async function GET() {}" },
      { file: "debug/secured/route.ts", content: "if (isCronRequestAuthorized(request)) {}" },
      { file: "debug/admin/route.ts", content: "await requireAdminSession()" },
      { file: "public/data/route.ts", content: "export async function GET() {}" },
    ])).toEqual(["debug/status/route.ts"]);
  });
});
