import { describe, expect, it } from "vitest";
import { hasSameOrigin } from "./price-detection-request";

describe("price detection origin behind nginx", () => {
  const request = (origin: string, host = "stockman.r-e.kr") => new Request("http://localhost:3000/api/public/price-detection/rules/write", {
    method: "POST", headers: { origin, host, "x-forwarded-host": "untrusted.example" },
  });

  it("accepts the canonical HTTPS origin with the forwarded public host", () => {
    expect(hasSameOrigin(request("https://stockman.r-e.kr"))).toBe(true);
  });

  it("rejects unrelated, internal and malformed origins on the public host", () => {
    for (const origin of ["https://evil.example", "http://localhost:3000", "https://stockman.r-e.kr.evil.example", "null"]) {
      expect(hasSameOrigin(request(origin))).toBe(false);
    }
  });

  it("preserves same-origin local development", () => {
    expect(hasSameOrigin(request("http://localhost:3000", "localhost:3000"))).toBe(true);
    expect(hasSameOrigin(request("https://stockman.r-e.kr", "evil.example"))).toBe(false);
  });
});
