import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import * as schema from "./schema";
import { latestSecDisclosureSnapshot } from "./sec-disclosure-snapshot";

describe("SEC disclosure snapshot lookup", () => {
  it("selects both fields in one lateral lookup and preserves the accession filter", () => {
    const db = drizzle.mock({ schema });
    const snapshot = latestSecDisclosureSnapshot(db);
    const query = db.select({ id: snapshot.snapshotId, fetchedAt: snapshot.fetchedAt })
      .from(schema.secSubmissions).leftJoinLateral(snapshot, sql`true`)
      .where(eq(schema.secSubmissions.form, "8-K")).toSQL();
    expect(query.sql.match(/left join lateral/g)).toHaveLength(1);
    expect(query.sql).toContain("accessionNumber");
    expect(query.sql).toContain('"sec_submissions"."accession"');
    expect(query.sql).toContain('"sec_source_snapshots"."fetched_at" desc');
    expect(query.params).toEqual(["SUBMISSIONS", 1, "8-K"]);
  });
});

const url = process.env.DISCLOSURE_TEST_DATABASE_URL;
describe.skipIf(!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))("PostgreSQL SEC snapshot comparison", () => {
  it("matches both scalar lookups with one snapshot scan", async () => {
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await client.query("BEGIN");
      await client.query(`CREATE TEMP TABLE sec_submissions (accession text, cik text) ON COMMIT DROP;
        CREATE TEMP TABLE sec_source_snapshots (id bigint, source_type text, source_key text, raw_payload text, fetched_at timestamptz) ON COMMIT DROP;
        CREATE INDEX ON sec_source_snapshots(source_type,source_key,fetched_at DESC,id DESC);
        INSERT INTO sec_submissions SELECT 'a'||i, 'c'||(i/5) FROM generate_series(0,499) i;
        INSERT INTO sec_source_snapshots
        SELECT c*4+v, 'SUBMISSIONS','c'||c,
          json_build_object('filings',json_build_object('recent',json_build_object('accessionNumber',
            (SELECT json_agg('a'||(c*5+n)) FROM generate_series(0,4) n))))::text,
          timestamptz '2026-12-01Z' + v * interval '1 day'
        FROM generate_series(0,98) c CROSS JOIN generate_series(1,4) v;
        ANALYZE sec_submissions; ANALYZE sec_source_snapshots`);
      const match = `s.source_type='SUBMISSIONS' AND s.source_key=u.cik AND
        s.raw_payload::jsonb->'filings'->'recent'->'accessionNumber' @> jsonb_build_array(u.accession)`;
      const baseline = `SELECT u.accession,
        (SELECT s.id::text FROM sec_source_snapshots s WHERE ${match} ORDER BY s.fetched_at DESC LIMIT 1) AS id,
        (SELECT max(s.fetched_at) FROM sec_source_snapshots s WHERE ${match}) AS fetched_at
        FROM sec_submissions u ORDER BY u.accession`;
      const db = drizzle(client, { schema });
      const snapshot = latestSecDisclosureSnapshot(db);
      const query = db.select({ accession: schema.secSubmissions.accession, id: snapshot.snapshotId, fetched_at: snapshot.fetchedAt })
        .from(schema.secSubmissions).leftJoinLateral(snapshot, sql`true`).orderBy(schema.secSubmissions.accession).toSQL();
      const actual = (await client.query(query.sql, query.params)).rows.map(({ snapshot_id, ...row }) => ({ ...row, id: snapshot_id }));
      expect(actual).toEqual((await client.query(baseline)).rows);
      async function scans(statement: string, params: unknown[] = []) {
        const plan = (await client.query("EXPLAIN (ANALYZE, FORMAT JSON) " + statement, params)).rows[0]["QUERY PLAN"][0].Plan;
        function visit(node: any): number {
          return (node["Relation Name"] === "sec_source_snapshots" ? node["Actual Loops"] : 0)
            + (node.Plans ?? []).reduce((sum: number, child: any) => sum + visit(child), 0);
        }
        return visit(plan);
      }
      const before = await scans(baseline);
      const after = await scans(query.sql, query.params);
      expect(before).toBe(1000);
      expect(after).toBe(500);
      console.info("SEC snapshot scan loops", { before, after });
    } finally {
      await client.query("ROLLBACK");
      await client.end();
    }
  }, 60000);
});
