import { describe, expect, it } from "vitest";
import { containsLiteralPowerShellNewline, findLatestDatedEntry } from "./development-log-contract.mjs";

describe("containsLiteralPowerShellNewline", () => {
  it("detects escaped newline text that would collapse Markdown log structure", () => {
    const tick = String.fromCharCode(96);
    expect(containsLiteralPowerShellNewline(`before ${tick}r${tick}n after`)).toBe(true);
    expect(containsLiteralPowerShellNewline("normal Markdown line break\nnext line")).toBe(false);
  });
});

describe("findLatestDatedEntry", () => {
  it("recognizes the legacy level-three dated heading", () => {
    const entry = findLatestDatedEntry("### 2026-12-02 — legacy\ntext\n## [2026-11-24] older\nold");
    expect(entry?.date).toBe("2026-12-02");
    expect(entry?.content).toContain("legacy\ntext");
    expect(entry?.content).not.toContain("older");
  });

  it("selects the newest date even when headings are out of order", () => {
    const entry = findLatestDatedEntry("## [2026-11-24] older\nold\n### 2026-12-02 — newest\nnew");
    expect(entry?.date).toBe("2026-12-02");
    expect(entry?.content).toContain("newest\nnew");
  });

  it("uses the first entry when multiple headings share the latest date", () => {
    const entry = findLatestDatedEntry("## [2026-12-02] current\ncurrent\n### 2026-12-02 — nested history\nhistory\n## [2026-11-24] older");
    expect(entry?.heading).toBe("## [2026-12-02] current");
    expect(entry?.content).not.toContain("nested history");
  });

  it("returns null when no dated heading exists", () => {
    expect(findLatestDatedEntry("# no date\ntext")).toBeNull();
  });

  it("ignores impossible calendar dates instead of treating them as the latest entry", () => {
    const entry = findLatestDatedEntry("## [2026-99-99] typo\ninvalid\n## [2026-12-02] valid\nvalid");
    expect(entry?.date).toBe("2026-12-02");
    expect(entry?.content).toContain("valid");
  });

  it("accepts leap days only when they exist in the calendar", () => {
    expect(findLatestDatedEntry("## [2024-02-29] valid\nentry")?.date).toBe("2024-02-29");
    expect(findLatestDatedEntry("## [2025-02-29] invalid\nentry")).toBeNull();
  });
});
