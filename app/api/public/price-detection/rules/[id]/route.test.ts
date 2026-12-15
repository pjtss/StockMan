import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH, PUT, DELETE } from "./route";

vi.mock("@/lib/price-detection-rules", () => ({
  parsePriceRuleInput: (value: unknown) => value && typeof value === "object" && "market" in value ? value : null,
  updatePriceRule: vi.fn(async () => ({ id: "1" })),
  deletePriceRule: vi.fn(async () => true),
}));
vi.mock("@/lib/price-detection-public-rate-limit", () => ({
  consumePriceDetectionPublicLimit: () => ({ allowed: true }),
}));

const context = { params: Promise.resolve({ id: "1" }) };
function request(method: string, origin?: string) {
  return new Request("https://example.com/api/public/price-detection/rules/1", {
    method,
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    ...(method === "DELETE" ? {} : { body: JSON.stringify({ market: "KR" }) }),
  });
}
describe("public price rule writes", () => {
  it("supports PUT and PATCH with the same handler", async () => {
    expect(PUT).toBe(PATCH);
    expect((await PUT(request("PUT", "https://example.com"), context)).status).toBe(200);
    expect((await PATCH(request("PATCH", "https://example.com"), context)).status).toBe(200);
  });
  it("rejects missing or mismatched origins", async () => {
    expect((await PUT(request("PUT"), context)).status).toBe(403);
    expect((await DELETE(request("DELETE", "https://other.example"), context)).status).toBe(403);
    expect((await DELETE(request("DELETE", "https://example.com"), context)).status).toBe(200);
  });
});
