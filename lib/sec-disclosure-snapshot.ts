import { and, desc, eq, sql } from "drizzle-orm";
import type { getDb } from "./db";
import { secSourceSnapshots, secSubmissions } from "./schema";

/** Resolve both snapshot fields with one indexed lookup per submission. */
export function latestSecDisclosureSnapshot(db: Pick<ReturnType<typeof getDb>, "select">) {
  return db.select({
    snapshotId: sql<string>`${secSourceSnapshots.id}::text`.as("snapshot_id"),
    fetchedAt: secSourceSnapshots.fetchedAt,
  }).from(secSourceSnapshots).where(and(
    eq(secSourceSnapshots.sourceType, "SUBMISSIONS"),
    eq(secSourceSnapshots.sourceKey, secSubmissions.cik),
    sql`${secSourceSnapshots.rawPayload}::jsonb->'filings'->'recent'->'accessionNumber' @> jsonb_build_array(${secSubmissions.accession})`,
  )).orderBy(desc(secSourceSnapshots.fetchedAt), desc(secSourceSnapshots.id)).limit(1).as("latest_sec_snapshot");
}
