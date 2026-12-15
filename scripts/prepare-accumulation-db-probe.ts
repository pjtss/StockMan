import { cacheDateCutoff } from "../lib/accumulation-session";
import { ACCUMULATION_POLICY } from "../lib/accumulation-screener-core";
import { buildBulkProbeSql, bulkProbeCutoff } from "./accumulation-bulk-probe-sql";

const now = new Date();
const regions = ["KR", "US"] as const;
process.stdout.write(JSON.stringify(regions.map(region => {
  const cutoff = cacheDateCutoff(region, now);
  return { region, sql: buildBulkProbeSql(region),
    values: [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], cutoff, ACCUMULATION_POLICY.historyBars, bulkProbeCutoff(cutoff)],
  };
})));
