import { describe, expect, it } from "vitest";
import { simulateLongOutcome } from "./daytrade-fill-simulation.mjs";

const bar = (date, open, high, low, close) => ({ date, open, high, low, close });
const config = { target: 0.02, stop: 0.01, hold: 3 };

describe("research OHLC fill simulation", () => {
  it("enters at the next bar open and ignores the signal bar range", () => {
    const rows = [bar("d1", 100, 120, 80, 100), bar("d2", 100, 101, 99.5, 100)];
    expect(simulateLongOutcome(rows, 0, config, { feeBps: 0 })).toMatchObject({ result: "TIME_EXIT", entryPrice: 100, exitPrice: 100 });
  });

  it("uses the observed opening price when a later bar gaps below the stop", () => {
    const rows = [bar("d1", 100, 101, 99.5, 100), bar("d2", 100, 101, 99.5, 100), bar("d3", 95, 98, 94, 96)];
    const result = simulateLongOutcome(rows, 0, config, { feeBps: 0 });
    expect(result).toMatchObject({ result: "STOP_GAP", exitPrice: 95 });
    expect(result.returnPct).toBeCloseTo(-0.05, 10);
  });

  it("resolves a same-bar stop and target touch as a stop", () => {
    const rows = [bar("d1", 100, 101, 99, 100), bar("d2", 100, 103, 98, 101)];
    const result = simulateLongOutcome(rows, 0, config, { feeBps: 0 });
    expect(result).toMatchObject({ result: "STOP", exitPrice: 99 });
    expect(result.returnPct).toBeCloseTo(-0.01, 10);
  });

  it("deducts fee and slippage from the gross exit return", () => {
    const rows = [bar("d1", 100, 101, 99.5, 100), bar("d2", 100, 103, 99.5, 102)];
    const result = simulateLongOutcome(rows, 0, config, { feeBps: 10, slippageBps: 5 });
    expect(result).toMatchObject({ result: "TARGET" });
    expect(result.grossReturn).toBeCloseTo(0.02, 10);
    expect(result.returnPct).toBeCloseTo(0.0185, 10);
  });
});
