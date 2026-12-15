import { describe, expect, it } from "vitest";
import { consumePriceDetectionPublicLimit } from "./price-detection-public-rate-limit";

describe("price detection write limits", () => {
  it("charges each symbol in a batch against the client limit", () => {
    const now = Date.now();
    expect(consumePriceDetectionPublicLimit("write", "batch-test", now, 19).allowed).toBe(true);
    expect(consumePriceDetectionPublicLimit("write", "batch-test", now, 2).allowed).toBe(false);
    expect(consumePriceDetectionPublicLimit("write", "batch-test", now, 1).allowed).toBe(true);
    expect(consumePriceDetectionPublicLimit("write", "batch-test", now, 1).allowed).toBe(false);
    expect(consumePriceDetectionPublicLimit("write", "batch-test", now + 600_000, 20).allowed).toBe(true);
  });
});
