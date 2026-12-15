import { describe, expect, it, vi } from "vitest";
import { inspectDatabaseSchema } from "./schema-health";

describe("schema inspection query scheduling", () => {
  it("starts the Flyway probe alongside catalog queries without a connection-only query", async () => {
    const pending: Array<(value: { rows: unknown[] }) => void> = [];
    const query = vi.fn((_text: string, _values?: unknown[]) => new Promise<{ rows: unknown[] }>(resolve => pending.push(resolve)));
    const inspection = inspectDatabaseSchema({ query } as never);
    expect(query).toHaveBeenCalledTimes(7);
    expect(query.mock.calls.map(call => String(call[0]))).not.toContain("SELECT 1");
    expect(String(query.mock.calls[0]?.[0])).toContain("flyway_schema_history");
    pending.forEach(resolve => resolve({ rows: [] }));
    expect(await inspection).toMatchObject({ connectionOk: true, schemaReady: false, flywayVersion: null });
  });

  it("reports a missing history table without treating the connection as failed", async () => {
    const query = vi.fn(async (text: string) => {
      if (text.includes("SELECT version FROM flyway_schema_history")) throw Object.assign(new Error("missing"), { code: "42P01" });
      return { rows: [] };
    });
    expect(await inspectDatabaseSchema({ query } as never)).toMatchObject({
      connectionOk: true, schemaReady: false, flywayVersion: null,
      missingTables: expect.arrayContaining(["flyway_schema_history"]),
    });
  });

  it("fails closed on other Flyway query errors", async () => {
    const query = vi.fn(async (text: string) => {
      if (text.includes("SELECT version FROM flyway_schema_history")) throw Object.assign(new Error("permission denied"), { code: "42501" });
      return { rows: [] };
    });
    expect(await inspectDatabaseSchema({ query } as never)).toMatchObject({ connectionOk: false, schemaReady: false, flywayVersion: null });
  });
});
