import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { refreshAccumulationHistoryCache } from "./accumulation-history-cache";
import { validDailyCandleSql } from "./candle-sql-quality";
import { commonStockEligibilitySql } from "./instrument-eligibility";

const compact = (value: string) => value.replace(/\s+/g, "");
const migration = readFileSync("db/migration/V199__accumulation_daily_history_cache.sql", "utf8");
const backfill = readFileSync("db/migration/V200__backfill_accumulation_daily_history.sql", "utf8");

describe("accumulation history cache contract", () => {
  it("uses the same candle and official eligibility predicates as the scanner", () => {
    expect(compact(migration)).toContain(compact(validDailyCandleSql("c")));
    for (const region of ["KR", "US"] as const) {
      expect(compact(backfill)).toContain(compact(commonStockEligibilitySql(region, "u")));
    }
    expect(readFileSync("db/migration/V200__backfill_accumulation_daily_history.sql.conf", "utf8")).toContain("executeInTransaction=false");
  });

  it.each(["KR", "US"] as const)("parameterizes symbol and region for %s", async region => {
    const execute = vi.fn().mockResolvedValue(undefined);
    await refreshAccumulationHistoryCache(execute, region, "market-input", "code-input");
    const query = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(query.sql).toContain(region === "KR" ? "kr_common_stock_universe" : "us_common_stock_universe");
    expect(query.sql).toContain("COMMON_STOCK");
    expect(query.sql).not.toContain("code-input");
    expect(query.params).toContain("code-input");
    expect(query.params).toContain("market-input");
  });
});
