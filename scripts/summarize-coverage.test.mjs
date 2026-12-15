import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { summarizeCoverage } from "./summarize-coverage.mjs";

const root = process.cwd();
const metric = (total, covered) => ({ lines: { total, covered }, branches: { total, covered } });

describe("coverage summary", () => {
  it("weights percentages by line counts and lists uncovered files", () => {
    const result = summarizeCoverage({
      total: {},
      [join(root, "lib", "a.ts")]: metric(10, 5),
      [join(root, "lib", "b.ts")]: metric(30, 0),
      [join(root, "app", "c.ts")]: metric(5, 5),
    }, root);
    expect(result.areas.lib.lines).toEqual({ total: 40, covered: 5, percent: 12.5 });
    expect(result.areas.lib.zeroLineFiles).toBe(1);
    expect(result.areas.components.lines.percent).toBeNull();
    expect(result.largestUncoveredFiles).toEqual([{ path: "lib/b.ts", lines: 30 }]);
  });
  it("rejects invalid metrics", () => {
    expect(() => summarizeCoverage({ total: {}, [join(root, "lib", "x.ts")]: metric(1, 2) }, root))
      .toThrow("INVALID_COVERAGE_METRIC");
    expect(() => summarizeCoverage(null, root)).toThrow("INVALID_COVERAGE_SUMMARY");
  });
});
