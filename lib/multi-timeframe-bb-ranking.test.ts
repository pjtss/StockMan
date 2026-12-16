import { describe, expect, it } from "vitest";
import { collectRankedResults } from "./multi-timeframe-bb-ranking";

type Candidate = { id: number; qualifies: boolean; score: number };
const compare = (left: Candidate, right: Candidate) => right.score - left.score;

describe("multi-timeframe scan result collection", () => {
  it("matches map/filter/sort/slice output and keeps stable order for ties", () => {
    for (const percent of [0, 1, 20, 50, 100]) {
      const inputs = Array.from({ length: 4820 }, (_, id): Candidate => ({
        id,
        qualifies: percent === 100 || id % 100 < percent,
        score: id % 13,
      }));
      for (const limit of [1, 30, 100, inputs.length]) {
        const expected = inputs.map(input => input.qualifies ? input : null)
          .filter((value): value is Candidate => value !== null)
          .sort(compare)
          .slice(0, limit);
        expect(collectRankedResults(inputs, input => input.qualifies ? input : null, compare, limit)).toEqual(expected);
      }
    }
  });
});
