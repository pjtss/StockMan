import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  fetchAllMarketRss: vi.fn(),
  archiveMarketRssFeed: vi.fn(),
}));

vi.mock("./db", () => ({ getDb: mocks.getDb }));
vi.mock("./market-rss-sources", async (importOriginal) => ({
  ...await importOriginal<typeof import("./market-rss-sources")>(),
  fetchAllMarketRss: mocks.fetchAllMarketRss,
}));
vi.mock("./source-payload-archive", () => ({ archiveMarketRssFeed: mocks.archiveMarketRssFeed }));

import { ingestMarketRssArticles } from "./market-rss-pipeline";

function createDb() {
  const returning = vi.fn(async () => [{ id: 17 }]);
  const onConflictDoUpdate = vi.fn(() => ({ returning }));
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  const insert = vi.fn(() => ({ values }));
  return { insert, values, onConflictDoUpdate, returning };
}

function feedItem(overrides: Record<string, unknown> = {}) {
  return {
    id: "story-1",
    source: "STOCKTITAN",
    title: "Acme (ACME) announces FDA approval",
    summary: "The regulator approved Acme's new treatment.",
    normalizedSummary: "Acme treatment approval",
    content: "Full report",
    link: "https://example.com/story-1",
    publishedAt: "2026-12-16T14:00:00.000Z",
    raw: { id: "story-1", published: "2026-12-16T14:00:00Z" },
    ...overrides,
  };
}

describe("market RSS ingestion pipeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDb.mockReturnValue(createDb());
  });

  it("deduplicates a source feed, archives it, and reports persisted rows", async () => {
    const db = createDb();
    mocks.getDb.mockReturnValue(db);
    mocks.fetchAllMarketRss.mockResolvedValue({
      fetchedAt: "2026-12-16T14:01:00.000Z",
      results: [{
        ok: true,
        source: "STOCKTITAN",
        feed: { fetchedAt: "2026-12-16T14:01:00.000Z", items: [feedItem(), feedItem()] },
      }],
    });
    mocks.archiveMarketRssFeed.mockResolvedValue("snapshot-1");

    const result = await ingestMarketRssArticles({ sources: ["STOCKTITAN"] });

    expect(mocks.fetchAllMarketRss).toHaveBeenCalledWith(["STOCKTITAN"]);
    expect(mocks.archiveMarketRssFeed).toHaveBeenCalledOnce();
    expect(db.insert).toHaveBeenCalledOnce();
    expect(db.values).toHaveBeenCalledOnce();
    const [rows] = db.values.mock.calls[0] as unknown as [Array<Record<string, unknown>>];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "STOCKTITAN",
      externalId: "story-1",
      sourceSnapshotId: "snapshot-1",
      normalizedSummary: "Acme treatment approval",
      rawPayload: JSON.stringify(feedItem().raw),
      notifyEligible: true,
      isBacklog: false,
    });
    expect(result).toMatchObject({
      fetchedAt: "2026-12-16T14:01:00.000Z",
      inserted: 1,
      insertedSemantics: "LEGACY_UPSERT_AFFECTED_ROW_COUNT",
      ingestFailureCount: 0,
      sourceResults: [{
        source: "STOCKTITAN",
        ok: true,
        ingestStatus: "STORED",
        count: 2,
        rawItemCount: 2,
        duplicateCount: 1,
        deduplicatedItemCount: 1,
        upsertAffectedRowCount: 1,
        snapshotStored: true,
      }],
    });
  });

  it("reports fetch failures and skipped feeds without attempting persistence", async () => {
    const db = createDb();
    mocks.getDb.mockReturnValue(db);
    mocks.fetchAllMarketRss.mockResolvedValue({
      fetchedAt: "2026-12-16T14:01:00.000Z",
      results: [
        { ok: false, source: "GLOBENEWSWIRE", error: new Error("upstream unavailable") },
        { ok: true, skipped: true, source: "YAHOO_FINANCE", feed: { fetchedAt: "2026-12-16T14:01:00.000Z", items: [feedItem({ source: "YAHOO_FINANCE" })] } },
      ],
    });

    const result = await ingestMarketRssArticles();

    expect(db.insert).not.toHaveBeenCalled();
    expect(mocks.archiveMarketRssFeed).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      inserted: 0,
      ingestFailureCount: 1,
      sourceResults: [
        { source: "GLOBENEWSWIRE", ok: false, ingestStatus: "FETCH_FAILED", count: 0, snapshotStored: false },
        { source: "YAHOO_FINANCE", ok: true, skipped: true, ingestStatus: "SKIPPED", count: 1, snapshotStored: false },
      ],
    });
  });

  it("continues with later feeds when one archive fails", async () => {
    const db = createDb();
    mocks.getDb.mockReturnValue(db);
    mocks.fetchAllMarketRss.mockResolvedValue({
      fetchedAt: "2026-12-16T14:01:00.000Z",
      results: [
        { ok: true, source: "GLOBENEWSWIRE", feed: { fetchedAt: "2026-12-16T14:00:00.000Z", items: [feedItem({ source: "GLOBENEWSWIRE" })] } },
        { ok: true, source: "STOCKTITAN", feed: { fetchedAt: "2026-12-16T14:01:00.000Z", items: [feedItem()] } },
      ],
    });
    mocks.archiveMarketRssFeed.mockResolvedValueOnce(null).mockResolvedValueOnce("snapshot-2");

    const result = await ingestMarketRssArticles();

    expect(mocks.archiveMarketRssFeed).toHaveBeenCalledTimes(2);
    expect(db.insert).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      inserted: 1,
      ingestFailureCount: 1,
      sourceResults: [
        { source: "GLOBENEWSWIRE", ok: false, ingestStatus: "PERSIST_FAILED", snapshotStored: false },
        { source: "STOCKTITAN", ok: true, ingestStatus: "STORED", snapshotStored: true, upsertAffectedRowCount: 1 },
      ],
    });
  });
});
