import { describe, expect, it } from "vitest";
import { normalizeNewsTitle, scoreNewsTitle } from "./news-title-filter";

describe("news title catalyst filter", () => {
  it("matches normalized positive variants", () => { expect(scoreNewsTitle("FDA가 승인한 신약").eligible).toBe(true); });
  it("rejects dilution headlines", () => { expect(scoreNewsTitle("Company announces ATM offering").eligible).toBe(false); });
  it("does not treat neutral headlines as catalysts", () => { expect(scoreNewsTitle("Company announces conference participation").eligible).toBe(false); });
  it("collapses punctuation, symbols, and Unicode whitespace in one normalized separator", () => {
    expect(normalizeNewsTitle("  ＦＤＡ\t—\napproval　＆　clinical / phase 3…  ")).toBe("fda approval clinical phase 3");
  });
  it("preserves normalized multi-keyword scoring and match order", () => {
    expect(scoreNewsTitle("ＦＤＡ approval: clinical phase 3 endpoint; ATM offering")).toMatchObject({
      positiveScore: 9,
      negativeScore: 10,
      score: -1,
      positiveMatches: ["fda", "승인", "허가", "clearance", "임상", "clinical", "phase 3", "phase iii", "endpoint"],
      negativeMatches: ["atm", "offering"],
      eligible: false,
    });
  });
});
