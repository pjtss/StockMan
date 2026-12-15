import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { hydrateDisclosureRssPage, hydrateDisclosureSecPage } from "./disclosure-page-hydration";

const url = process.env.DISCLOSURE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("disclosure RSS hydration on PostgreSQL", () => {
  it("hydrates SEC snapshots only for selected accessions", async () => {
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      await db.query(`BEGIN;
        CREATE TEMP TABLE sec_page_test (accession text PRIMARY KEY, filing_date date NOT NULL, body text NOT NULL) ON COMMIT DROP;
        INSERT INTO sec_page_test SELECT i::text, date '2026-12-16', repeat('x',2048) FROM generate_series(1,10000) i;`);
      const keys = (await db.query("SELECT accession FROM sec_page_test ORDER BY filing_date DESC,accession ASC")).rows.map(row => String(row.accession));
      const selected = keys.slice(9800, 9900);
      const page = selected.map(key => ({ id: "SEC:" + key, sourceType: "SEC_EDGAR", body: "" }));
      let loaded = 0;
      const hydrated = await hydrateDisclosureSecPage(page, keys, async accessions => {
        const rows = (await db.query("SELECT accession,body FROM sec_page_test WHERE accession=ANY($1::text[])", [accessions])).rows;
        loaded = rows.length;
        return rows.map(row => ({ id: "SEC:" + row.accession, sourceType: "SEC_EDGAR", body: row.body }));
      });
      expect(loaded).toBe(100);
      expect(hydrated.map(row => row.id)).toEqual(page.map(row => row.id));
      expect(hydrated.every(row => row.body.length === 2048)).toBe(true);
    } finally { await db.query("ROLLBACK"); await db.end(); }
  }, 60000);
  it("hydrates a mixed deep page with the same content and less driver payload", async () => {
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      await db.query(`BEGIN;
        CREATE TEMP TABLE rss_hydration_test (id integer PRIMARY KEY, source text NOT NULL, external_id text NOT NULL,
          published_at timestamptz NOT NULL, content text NOT NULL) ON COMMIT DROP;
        INSERT INTO rss_hydration_test SELECT i, CASE WHEN i%2=0 THEN 'A' ELSE 'B' END, i::text,
          timestamptz '2026-12-16 12:00Z' - (i/7) * interval '1 second', repeat('x',2048)
          FROM generate_series(1,10000) i;`);
      const columns = 'id,source,external_id AS "externalId",published_at AS "publishedAt"';
      const order = " ORDER BY published_at DESC,external_id ASC,source ASC,id ASC";
      const full = (await db.query("SELECT " + columns + ",content FROM rss_hydration_test" + order + " LIMIT 10000")).rows;
      const keys = (await db.query("SELECT " + columns + " FROM rss_hydration_test" + order + " LIMIT 10000")).rows;
      type Row = { id: number; source: string; externalId: string; publishedAt: Date; content?: string };
      const map = (row: Row) => ({ ...row, id: row.source + ":" + row.externalId, sourceType: "RSS", content: row.content ?? "" });
      const sort = (a: ReturnType<typeof map>, b: ReturnType<typeof map>) =>
        b.publishedAt.getTime() - a.publishedAt.getTime() || a.source.localeCompare(b.source) || a.externalId.localeCompare(b.externalId);
      const other = { id: "SEC:1", sourceType: "SEC", content: "filing" };
      const original = [...full.map(map).sort(sort), other].slice(9800, 10001);
      const selected = [...keys.map(map).sort(sort), other].slice(9800, 10001);
      let pageBytes = 0, loaded = 0;
      const hydrated = await hydrateDisclosureRssPage(selected, keys, async ids => {
        loaded = ids.length;
        const rows = (await db.query("SELECT " + columns + ",content FROM rss_hydration_test WHERE id=ANY($1::int[])", [ids])).rows;
        pageBytes = Buffer.byteLength(JSON.stringify(rows));
        return rows.map(map);
      });
      expect(hydrated).toEqual(original);
      expect(loaded).toBe(200);
      const before = Buffer.byteLength(JSON.stringify(full));
      const after = Buffer.byteLength(JSON.stringify(keys)) + pageBytes;
      expect(after).toBeLessThan(before / 5);
      process.stdout.write(`RSS driver JSON bytes: ${before} -> ${after}\n`);
    } finally {
      await db.query("ROLLBACK");
      await db.end();
    }
  }, 60000);
});
