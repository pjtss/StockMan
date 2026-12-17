import { Client } from "pg";
import { loadLocalEnv } from "./local-env.mjs";
import {
  BOLLINGER_HISTORY_LOOKBACK_DAYS,
  BOLLINGER_HISTORY_MAX_ROWS_PER_MODULE,
  BOLLINGER_HISTORY_QUERY,
  summarizeBollingerHistoryRows,
} from "./bollinger-history-report.mjs";

loadLocalEnv({ required: true });
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");

const databaseUrl = new URL(process.env.DATABASE_URL);
const isLocalDatabase = ["localhost", "127.0.0.1"].includes(databaseUrl.hostname);
const client = new Client({ connectionString: process.env.DATABASE_URL, ...(isLocalDatabase ? {} : { ssl: { rejectUnauthorized: false } }) });

try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const { rows } = await client.query(BOLLINGER_HISTORY_QUERY, [BOLLINGER_HISTORY_LOOKBACK_DAYS, BOLLINGER_HISTORY_MAX_ROWS_PER_MODULE]);
  const output = summarizeBollingerHistoryRows(rows);

  console.log(JSON.stringify({ measuredAt: new Date().toISOString(), lookbackDays: BOLLINGER_HISTORY_LOOKBACK_DAYS, maximumRowsPerModule: BOLLINGER_HISTORY_MAX_ROWS_PER_MODULE, excludedCacheHits: true, groups: output }, null, 2));
  await client.query("COMMIT");
} catch (error) {
  try { await client.query("ROLLBACK"); } catch {}
  throw error;
} finally {
  await client.end();
}
