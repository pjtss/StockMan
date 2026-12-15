import { buildAccumulationSql } from "../lib/accumulation-repository";
import { cacheDateCutoff } from "../lib/accumulation-session";
import { ACCUMULATION_POLICY } from "../lib/accumulation-screener-core";

const now = new Date();
const regions = ["KR", "US"] as const;
process.stdout.write(JSON.stringify(regions.map(region => ({
  region, sql: buildAccumulationSql(region),
  values: [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], cacheDateCutoff(region, now), ACCUMULATION_POLICY.historyBars],
}))));
