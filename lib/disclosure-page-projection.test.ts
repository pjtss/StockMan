import { expect, it } from "vitest";
import { projectDisclosureRssKey } from "./disclosure-page-hydration";

it("keeps all RSS merge sort fields with a smaller intermediate representation", () => {
  const keys = Array.from({ length: 10000 }, (_, i) => ({
    id: i, source: "SEC_EDGAR", externalId: String(i), rssTimestampPrecision: i % 3 ? "INSTANT" : "DATE",
    rssPublishedDate: "2026-12-16", publishedAt: new Date(1800000000000 - i * 1000),
  }));
  const previous = keys.map(key => ({
    id: key.source + ":" + key.externalId, source: key.source, externalId: key.externalId,
    sourceType: "RSS", sourceSnapshotId: null, title: "", summary: "", content: "", link: "",
    detectedTicker: null, fetchedAt: null, publishedAt: key.rssTimestampPrecision === "INSTANT" ? key.publishedAt : null,
    filedAt: key.rssPublishedDate, filedAtPrecision: key.rssTimestampPrecision === "DATE" ? "DATE" : "UNKNOWN",
    sortBasis: key.rssTimestampPrecision === "INSTANT" ? "PUBLISHED_INSTANT" : "UNKNOWN", companyNames: [], tickers: [],
    contentStatus: "METADATA_ONLY",
  }));
  const projected = keys.map(projectDisclosureRssKey);
  for (let i = 0; i < keys.length; i++) {
    const { id, source, externalId, sourceType, publishedAt, filedAt, fetchedAt, sortBasis } = previous[i];
    expect(projected[i]).toEqual({ id, source, externalId, sourceType, publishedAt, filedAt, fetchedAt, sortBasis });
  }
  const before = Buffer.byteLength(JSON.stringify(previous)), after = Buffer.byteLength(JSON.stringify(projected));
  expect(after).toBeLessThan(before * 0.75);
  process.stdout.write(`RSS merge JSON bytes: ${before} -> ${after}\n`);
});
