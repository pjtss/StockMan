import { describe, expect, it } from "vitest";
import { disclosureBatchPlan } from "./disclosure-batch-plan";

describe("disclosure batch plan", () => {
  it("skips exhausted sources and limits the final batch", () => {
    expect([...disclosureBatchPlan({ rss: 1200, filings: 501, sec: 20 })]).toEqual([
      { skip: 0, rss: 500, filings: 500, sec: 20 },
      { skip: 500, rss: 500, filings: 1, sec: 0 },
      { skip: 1000, rss: 200, filings: 0, sec: 0 },
    ]);
  });
  it("handles empty sources and rejects invalid batch sizes", () => {
    expect([...disclosureBatchPlan({ rss: 0, filings: 0, sec: 0 })]).toEqual([]);
    expect(() => [...disclosureBatchPlan({ rss: 1, filings: 0, sec: 0 }, 0)]).toThrow("INVALID_BATCH_SIZE");
  });
});
