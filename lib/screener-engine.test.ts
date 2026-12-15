import { describe, expect, it } from "vitest";
import { evaluateScreenerFilters, rankScreenerResults } from "./screener-engine";
import { calculateRvol } from "./db-screener";
describe("screener engine", () => {
  it("matches every result when no filters are supplied", () => {
    expect(evaluateScreenerFilters({ "D.close": 100 }, { filters: [], logic: "OR" }).matched).toBe(true);
  });
  it("evaluates AND conditions", () => { const r=evaluateScreenerFilters({marketCap:100, "D.rvol":1.2},{filters:[{field:"marketCap",operator:">=",value:100},{field:"D.rvol",operator:">=",value:1}],logic:"AND"}); expect(r.matched).toBe(true); });
  it("evaluates OR conditions across the direct filter list", () => {
    const r = evaluateScreenerFilters(
      { marketCap: 90, "D.rvol": 1.2 },
      {
        filters: [
          { field: "marketCap", operator: ">=", value: 100 },
          { field: "D.rvol", operator: ">=", value: 1 },
        ],
        logic: "OR",
      },
    );
    expect(r.matched).toBe(true);
  });
  it("keeps failed reasons", () => { const r=evaluateScreenerFilters({marketCap:90},{filters:[{field:"marketCap",operator:">=",value:100}]}); expect(r.failureReasons).toHaveLength(1); });
  it("ranks descending", () => { const rows:any=[{name:"a",metrics:{score:1}},{name:"b",metrics:{score:2}}]; expect(rankScreenerResults(rows,{ranking:[{field:"score",direction:"DESC"}]}).map(x=>x.name)).toEqual(["b","a"]); });
  it("does not crash when a market-data name is missing", () => { const rows:any=[{name:null,code:"ZZZ",metrics:{}},{name:"Alpha",code:"AAA",metrics:{}}]; expect(rankScreenerResults(rows,{} as any).map(x=>x.code)).toEqual(["AAA","ZZZ"]); });
  it("supports pure fundamental/volume filters without a Bollinger condition", () => {
    const r = evaluateScreenerFilters({ marketCap: 50_000_000_000, "D.rvol": 2.1 }, { filters: [{ field: "marketCap", operator: ">=", value: 30_000_000_000 }, { field: "D.rvol", operator: ">=", value: 2 }] });
    expect(r.matched).toBe(true);
  });
  it("filters OBV and ADL signal trends independently", () => {
    const r = evaluateScreenerFilters({ "D.obv.signalTrend": "RISING", "D.adl.signalTrend": "FALLING" }, { filters: [{ field: "D.obv.signalTrend", operator: "=", value: "RISING" }, { field: "D.adl.signalTrend", operator: "=", value: "FALLING" }] });
    expect(r.matched).toBe(true);
  });
  it("calculates RVOL from the actual baseline candle count", () => {
    expect(calculateRvol(300, [100, 100, 100])).toBe(3);
    expect(calculateRvol(300, [])).toBeNull();
  });
});

describe("screener missing values and repeated fields", () => {
  it("places missing values last for both ranking directions", () => {
    const rows: any = [{code:"missing",metrics:{}},{code:"low",metrics:{score:1}},{code:"high",metrics:{score:2}}];
    for (const direction of ["ASC", "DESC"] as const) {
      expect(rankScreenerResults(rows, {ranking:[{field:"score",direction}]}).map(r=>r.code))
        .toEqual(direction === "ASC" ? ["low","high","missing"] : ["high","low","missing"]);
    }
  });
  it("reports the operator of each failed filter on the same field", () => {
    const result = evaluateScreenerFilters({score:5}, {filters:[
      {field:"score",operator:">",value:10},{field:"score",operator:"<",value:2}
    ]});
    expect(result.failureReasons).toEqual(["score > 10", "score < 2"]);
  });
  it("continues to the next ranking rule when both values are missing", () => {
    const rows: any = [{code:"a",metrics:{secondary:1}},{code:"b",metrics:{score:null,secondary:2}}];
    expect(rankScreenerResults(rows,{ranking:[{field:"score",direction:"DESC"},{field:"secondary",direction:"DESC"}]}).map(r=>r.code)).toEqual(["b","a"]);
  });
});

it("preserves Korean locale ordering including equal scores", () => {
  const rows: any = ["가나", "나무", "ABC", "가", "힣", "가나"].map((name, i) => ({name, code:String(i), metrics:{score:1}}));
  const expected = [...rows].sort((a,b) => a.name.localeCompare(b.name, "ko")).map(r => r.code);
  expect(rankScreenerResults(rows, {ranking:[{field:"score",direction:"DESC"}]}).map(r=>r.code)).toEqual(expected);
});
