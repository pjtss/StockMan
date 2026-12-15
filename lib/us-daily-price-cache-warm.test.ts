import { describe, expect, it } from "vitest";
import { buildUsGroupedUnderfilledDailyWarmQuery, buildUsGroupedUnderfilledDailyWarmSampleQuery, buildUsUnderfilledDailyWarmQuery, buildUsUnderfilledDailyWarmSampleQuery, buildUsWarmEligibilitySql, durationPercentile, durationPercentiles, resolveUsDailyWarmConcurrency } from "./us-daily-price-cache-warm";

describe("US daily cache warm eligibility", () => {
  it("builds the underfilled history predicate once for worker and EXPLAIN diagnostics", () => {
    const query = buildUsUnderfilledDailyWarmQuery();
    expect(query).toContain("FROM us_common_stock_universe u");
    expect(query).not.toContain("u.daily_active = true");
    expect(query).toContain("LIMIT 1 OFFSET 34");
    expect(query).toContain("COALESCE(c.raw_payload, '') = ''");
    expect(query).toContain("us_daily_payload_backfill_state");
    expect(query).toContain("s.eligibility_fingerprint = md5(jsonb_build_array");
    expect(query).toContain("c.timeframe = 'D'");
    expect(query).toContain("COMMON_STOCK");
  });

  it("builds a grouped candidate with equivalent underfilled semantics for plan comparison", () => {
    const query = buildUsGroupedUnderfilledDailyWarmQuery();
    expect(query).toContain("COUNT(*)::int AS valid_count");
    expect(query).toContain("BOOL_OR(COALESCE(c.raw_payload, '') = '')");
    expect(query).toContain("LEFT JOIN daily_history h ON h.market = u.market AND h.code = u.code");
    expect(query).toContain("COALESCE(h.valid_count, 0) < 35");
    expect(query).toContain("COALESCE(h.has_empty_raw, false) AND s.code IS NULL");
    expect(query).toContain("us_daily_payload_backfill_state");
    expect(query).toContain("s.eligibility_fingerprint = md5(jsonb_build_array");
    expect(query).toContain("COMMON_STOCK");
  });

  it("builds a bounded grouped sample with the deterministic universe and payload-state semantics", () => {
    const sample = buildUsGroupedUnderfilledDailyWarmSampleQuery(25);
    expect(sample).toContain("WITH sample_universe AS MATERIALIZED");
    expect(sample).toContain("ORDER BY md5(u.market || ':' || u.code)");
    expect(sample).toContain("LIMIT 25");
    expect(sample).toContain("daily_history AS MATERIALIZED");
    expect(sample).toContain("COUNT(*)::int AS valid_count");
    expect(sample).toContain("BOOL_OR(COALESCE(c.raw_payload, '') = '')");
    expect(sample).toContain("LEFT JOIN us_daily_payload_backfill_state s");
    expect(sample).toContain("s.eligibility_fingerprint = md5(jsonb_build_array");
    expect(sample).toContain("COALESCE(h.valid_count, 0) < 35");
    expect(sample).toContain("COALESCE(h.has_empty_raw, false) AND s.code IS NULL");
    expect(sample).toContain("COMMON_STOCK");
    const shortHistory = buildUsGroupedUnderfilledDailyWarmSampleQuery(25, "short_history");
    expect(shortHistory).toContain("COALESCE(h.valid_count, 0) < 35");
    expect(shortHistory).not.toContain("raw_payload");
    const emptyPayload = buildUsGroupedUnderfilledDailyWarmSampleQuery(25, "empty_payload");
    expect(emptyPayload).toContain("COALESCE(h.has_empty_raw, false) AND s.code IS NULL");
    expect(emptyPayload).toContain("eligibility_fingerprint");
    expect(() => buildUsGroupedUnderfilledDailyWarmSampleQuery(0)).toThrow("INVALID_UNDERFILLED_SAMPLE_SIZE");
    expect(() => buildUsGroupedUnderfilledDailyWarmSampleQuery(51)).toThrow("INVALID_UNDERFILLED_SAMPLE_SIZE");
  });

  it("builds a deterministic bounded sample with the worker underfilled predicate", () => {
    const sample = buildUsUnderfilledDailyWarmSampleQuery(25);
    const worker = buildUsUnderfilledDailyWarmQuery();
    expect(sample).toContain("WITH sample_universe AS MATERIALIZED");
    expect(sample).toContain("u.name, u.english_name, u.instrument_type");
    expect(sample).toContain("u.security_type, u.etp_type, u.is_etf, u.is_leveraged");
    expect(sample).toContain("ORDER BY md5(u.market || ':' || u.code)");
    expect(sample).toContain("LIMIT 25");
    expect(sample).toContain("LIMIT 1 OFFSET 34");
    expect(sample).toContain("COALESCE(c.raw_payload, '') = ''");
    expect(sample.match(/LIMIT 1 OFFSET 34/g)).toHaveLength(1);
    expect(sample.match(/COALESCE\(c\.raw_payload, ''\) = ''/g)).toHaveLength(1);
    expect(worker).toContain("AND (NOT EXISTS (");
    expect(() => buildUsUnderfilledDailyWarmSampleQuery(0)).toThrow("INVALID_UNDERFILLED_SAMPLE_SIZE");
    expect(() => buildUsUnderfilledDailyWarmSampleQuery(51)).toThrow("INVALID_UNDERFILLED_SAMPLE_SIZE");
    const shortHistory = buildUsUnderfilledDailyWarmSampleQuery(25, "short_history");
    expect(shortHistory).toContain("LIMIT 1 OFFSET 34");
    expect(shortHistory).not.toContain("raw_payload");
    const emptyPayload = buildUsUnderfilledDailyWarmSampleQuery(25, "empty_payload");
    expect(emptyPayload).toContain("COALESCE(c.raw_payload, '') = ''");
    expect(emptyPayload).toContain("us_daily_payload_backfill_state");
    expect(emptyPayload).not.toContain("OFFSET 34");
    expect(() => buildUsUnderfilledDailyWarmSampleQuery(25, "unsupported" as never)).toThrow("INVALID_UNDERFILLED_SAMPLE_PART");
  });

  it("uses full product classification while allowing stale daily-active rows to be recached", () => {
    const sql = buildUsWarmEligibilitySql();
    for (const flag of ["enabled", "instrument_type", "is_etf", "is_warrant", "is_derivative", "is_dr", "is_leveraged", "is_inverse"]) {
      expect(sql).toContain(`u.${flag}`);
    }
    expect(sql).not.toContain("daily_active");
  });

  it("requires daily activity for live cache coverage", () => {
    expect(buildUsWarmEligibilitySql("u", true)).toContain("u.daily_active = true");
  });

  it("defaults to the baseline four workers and keeps the configured ceiling at eight", () => {
    expect(resolveUsDailyWarmConcurrency()).toBe(4);
    expect(resolveUsDailyWarmConcurrency(10)).toBe(8);
    expect(resolveUsDailyWarmConcurrency(0)).toBe(1);
  });

  it("reports bounded latency percentiles for stage timing diagnostics", () => {
    expect(durationPercentile([], 0.95)).toBeNull();
    expect(durationPercentile([9, 1, 4, 7, 2], 0.5)).toBe(4);
    expect(durationPercentile([9, 1, 4, 7, 2], 0.95)).toBe(9);
  });
});

it("uses the default worker count for non-finite input", () => {
  for (const value of [NaN, Infinity, -Infinity]) expect(resolveUsDailyWarmConcurrency(value)).toBe(4);
  expect(resolveUsDailyWarmConcurrency(2.9)).toBe(2);
});

it("shares percentile sorting without mutating samples", () => {
  const samples = [9, 1, 4, 7, 2];
  expect(durationPercentiles(samples, [0.5, 0.95])).toEqual([4, 9]);
  expect(samples).toEqual([9, 1, 4, 7, 2]);
  expect(durationPercentiles([], [0.5, 0.95])).toEqual([null, null]);
  for (const size of [1, 2, 35, 1000]) {
    const values = Array.from({ length: size }, (_, i) => (i * 7919) % 997 + 0.4);
    const expected = [0.5, 0.95].map((p) => {
      const sorted = [...values].sort((a, b) => a - b);
      return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]);
    });
    expect(durationPercentiles(values, [0.5, 0.95])).toEqual(expected);
  }
});
