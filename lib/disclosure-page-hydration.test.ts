import { describe, expect, it, vi } from "vitest";
import { hydrateDisclosureRssPage, hydrateDisclosureSecPage } from "./disclosure-page-hydration";

describe("disclosure page hydration", () => {
  const keys = [{ id: 1, source: "RSS", externalId: "a" }, { id: 2, source: "RSS", externalId: "b" }];
  it("loads only selected RSS rows and preserves merged page order", async () => {
    const items = [{ id: "SEC:c", sourceType: "SEC" }, { id: "RSS:b", sourceType: "RSS" }];
    const full = { id: "RSS:b", sourceType: "RSS", content: "body" };
    const load = vi.fn(async () => [full]);
    expect(await hydrateDisclosureRssPage(items, keys, load)).toEqual([items[0], full]);
    expect(load).toHaveBeenCalledWith([2]);
  });
  it("rejects missing rows rather than returning incomplete content", async () => {
    await expect(hydrateDisclosureRssPage([{ id: "RSS:b", sourceType: "RSS" }], keys, async () => []))
      .rejects.toThrow("DISCLOSURE_RSS_ROW_MISSING");
  });
  it("skips loading when the page has no RSS", async () => {
    const load = vi.fn(async () => []);
    await hydrateDisclosureRssPage([{ id: "SEC:c", sourceType: "SEC" }], keys, load);
    expect(load).not.toHaveBeenCalled();
  });
});

it("hydrates only selected SEC accessions after merging", async () => {
  const items = [{ id: "RSS:a", sourceType: "RSS" }, { id: "SEC:two", sourceType: "SEC_EDGAR" }];
  const full = { id: "SEC:two", sourceType: "SEC_EDGAR", sourceSnapshotId: "42" };
  const load = vi.fn(async () => [full]);
  expect(await hydrateDisclosureSecPage(items, ["one", "two"], load)).toEqual([items[0], full]);
  expect(load).toHaveBeenCalledWith(["two"]);
  await expect(hydrateDisclosureSecPage(items, ["one"], load)).rejects.toThrow("DISCLOSURE_SEC_KEY_MISSING");
});
