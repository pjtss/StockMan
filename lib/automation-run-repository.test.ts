import { describe, expect, it, vi } from "vitest";
import { buildStaleRunReconciliationQuery, failOrphanedAutomationRun } from "./automation-run-repository";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), getPool: () => ({ query }) }));

describe("stale automation run reconciliation query", () => {
  it("casts timeout parameters to numeric before multiplying by an interval", () => {
    const query = buildStaleRunReconciliationQuery();
    expect(query.text).toContain("$2::double precision ELSE $1::double precision");
    expect(query.text).toContain("* INTERVAL '1 second'");
    expect(query.values).toEqual([7200, 18000]);
  });
});

it("binds the orphan recovery message as text inside PostgreSQL's polymorphic JSON builder", async () => {
  query.mockResolvedValueOnce({ rows: [{ id: "466597" }] });
  await expect(failOrphanedAutomationRun("466597")).resolves.toBe(true);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("'AUTOMATION_RUN_ORPHANED', 'message', $2::text"),
    ["466597", expect.any(String)],
  );
});
