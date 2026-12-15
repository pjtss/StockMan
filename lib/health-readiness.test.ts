import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ inspect: vi.fn(), query: vi.fn(), settings: vi.fn() }));
vi.mock("@/lib/schema-health", () => ({ inspectDatabaseSchema: mocks.inspect }));
vi.mock("@/lib/db", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/lib/feature-module-settings", () => ({ loadFeatureModuleSettings: mocks.settings }));
vi.mock("@/lib/feature-modules", () => ({ FEATURE_MODULES: [] }));

import { getHealthReadiness, getHealthSnapshot } from "./health-check";

const schema = {
  connectionOk: true, schemaReady: true, flywayVersion: "149",
  checkedTables: ["automation_runs"], missingTables: [], operationalTables: [],
  missingOperationalTables: [], missingOperationalColumns: [], retiredTablesPresent: [], latencyMs: 1,
};

afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

describe("public health readiness", () => {
  it("checks schema and required environment without reading automation history", async () => {
    vi.stubEnv("DATABASE_URL", "configured");
    mocks.inspect.mockResolvedValue(schema);
    const result = await getHealthReadiness();
    expect(result.status).toBe("ok");
    expect(mocks.inspect).toHaveBeenCalledTimes(1);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.settings).not.toHaveBeenCalled();
    vi.stubEnv("DATABASE_URL", "");
    expect((await getHealthReadiness()).status).toBe("degraded");
  });

  it("shares schema inspection with detailed health while preserving history reads", async () => {
    vi.stubEnv("DATABASE_URL", "configured");
    let finish!: (value: typeof schema) => void;
    mocks.inspect.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    mocks.query.mockResolvedValue({ rows: [] });
    mocks.settings.mockResolvedValue(null);
    const publicHealth = getHealthReadiness();
    const detailedHealth = getHealthSnapshot();
    expect(mocks.inspect).toHaveBeenCalledTimes(1);
    finish(schema);
    expect((await publicHealth).status).toBe("ok");
    expect((await detailedHealth).status).toBe("ok");
    expect(mocks.query).toHaveBeenCalledTimes(3);
  });
});
