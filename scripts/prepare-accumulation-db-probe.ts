import { cacheDateCutoff } from "../lib/accumulation-session";
import { ACCUMULATION_POLICY } from "../lib/accumulation-screener-core";
import { ACCUMULATION_PARTITIONS, buildPartitionedAccumulationSql } from "../lib/accumulation-repository";
import { buildAccumulationSampleSql } from "./accumulation-sample-sql";

const now = new Date();
const regions = ["KR", "US"] as const;
process.stdout.write(JSON.stringify(regions.map(region => {
  const cutoff = cacheDateCutoff(region, now);
  const sql = buildPartitionedAccumulationSql(region);
  return { region, sql, samples: [1, 10, 50].map(size => ({ size, sql: buildAccumulationSampleSql(sql, region, size) })),
    values: [region === "KR" ? ["KOSPI", "KOSDAQ"] : ["NAS", "NYS", "AMS"], cutoff, ACCUMULATION_POLICY.historyBars, ACCUMULATION_PARTITIONS, 0],
  };
})));
