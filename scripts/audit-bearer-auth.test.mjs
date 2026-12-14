import { describe, expect, it } from "vitest";
import { findDoubleEscapedBearerParsers, findRequiredCronRoutesMissingAuthentication, findDebugRoutesMissingAuthentication } from "./audit-bearer-auth.mjs";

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

  it("requires cron authentication on internal write and refresh actions", () => {
    expect(findRequiredCronRoutesMissingAuthentication([
      { file: "cron/health-probe-snapshot/route.ts", content: "export async function POST() {}" },
      { file: "cron/us-minute-obv-adl/route.ts", content: "export async function POST() {}" },
      { file: "cron/us-obv-divergence-snapshot/route.ts", content: "export async function POST() {}" },
      { file: "cron/health-probe-snapshot/route.ts", content: "if (isCronRequestAuthorized(request)) {}" },
      { file: "cron/us-minute-obv-adl/route.ts", content: "if (isCronRequestAuthorized(request)) {}" },
      { file: "cron/us-daily-cache/route.ts", content: "export async function POST() {}" },
      { file: "public/data/route.ts", content: "export async function GET() {}" },
    ])).toEqual(["cron/health-probe-snapshot/route.ts", "cron/us-minute-obv-adl/route.ts", "cron/us-obv-divergence-snapshot/route.ts"]);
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
