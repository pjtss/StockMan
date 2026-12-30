import { getPool } from "./db";
import { getCurrentUser } from "./user-auth";
import { commonStockEligibilitySql } from "./instrument-eligibility";

export type WatchlistMarket = "KR" | "US";
export type UserWatchlistItem = { market: WatchlistMarket; code: string; createdAt: string };

export async function getUserWatchlist() {
  const user = await getCurrentUser();
  if (!user) return null;
  const result = await getPool().query(
    `SELECT w.market, w.code, w.created_at FROM user_watchlist w
      WHERE w.user_id=$1 AND (w.market <> 'US' OR EXISTS (
        SELECT 1 FROM us_common_stock_universe u
         WHERE (UPPER(u.code)=UPPER(w.code) OR UPPER(u.realtime_symbol)=UPPER(w.code))
           AND ${commonStockEligibilitySql("US", "u")}
      )) ORDER BY w.created_at DESC`, [user.id]);
  return result.rows.map(row => ({ market: row.market as WatchlistMarket, code: row.code, createdAt: new Date(row.created_at).toISOString() }));
}

export async function addUserWatchlistItem(market: WatchlistMarket, code: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (market === "US") {
    const eligible = await getPool().query(
      `SELECT 1 FROM us_common_stock_universe u
        WHERE (UPPER(u.code)=UPPER($1) OR UPPER(u.realtime_symbol)=UPPER($1))
          AND ${commonStockEligibilitySql("US", "u")} LIMIT 1`, [code]);
    if (!eligible.rowCount) throw new Error("INSTRUMENT_NOT_ELIGIBLE");
  }
  const result = await getPool().query("INSERT INTO user_watchlist(user_id,market,code) VALUES($1,$2,$3) ON CONFLICT (user_id,market,code) DO UPDATE SET code=EXCLUDED.code RETURNING market,code,created_at", [user.id, market, code]);
  return result.rows[0];
}

export async function removeUserWatchlistItem(market: WatchlistMarket, code: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  await getPool().query("DELETE FROM user_watchlist WHERE user_id=$1 AND market=$2 AND code=$3", [user.id, market, code]);
  return true;
}
