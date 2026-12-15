import { pgTable, bigserial, bigint, text, timestamp, date, boolean, integer, uniqueIndex, index, check, json, jsonb, doublePrecision, primaryKey, numeric } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// 1. DART ë° SEC ê³µì ì´ë ¥ ìí°í°
export const filings = pgTable(
  "filings",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    company: text("company").notNull(),
    title: text("title").notNull(),
    judgment: text("judgment").notNull(),
    formType: text("form_type"),
    keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
    summary: text("summary").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    publishedDateSeoul: date("published_date_seoul").notNull(),
    link: text("link").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("filings_source_external_id_unique").on(table.source, table.externalId),
    uniqueIndex("filings_source_date_idx").on(table.source, table.publishedDateSeoul, table.publishedAt),
  ]
);

// 2. ìë¦¼ ë°ì¡ ìë£ ì´ë²¤í¸ ìí°í° (ì¤ë³µ ë°©ì§ì©)
export const alertEvents = pgTable(
  "alert_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("alert_events_source_external_id_unique").on(table.source, table.externalId),
  ]
);


// 3. ë¸ë¼ì°ì  ì¹ í¸ì êµ¬ë ìí°í°
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    enabled: boolean("enabled").notNull().default(false),
    dartEnabled: boolean("dart_enabled").notNull().default(false),
    intensityEnabled: boolean("intensity_enabled").notNull().default(false),
    risingEnabled: boolean("rising_enabled").notNull().default(false),
    previewMode: text("preview_mode").notNull().default("GENERIC"),
    preferenceRevision: integer("preference_revision").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

// 4. íë ê·¸ë¨ ìë¦¼ êµ¬ëì ìí°í°
export const telegramSubscribers = pgTable(
  "telegram_subscribers",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    chatId: text("chat_id").notNull().unique(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

// 5. KIS OpenAPI ì¡ì¸ì¤ í í° ìºì ìí°í°
export const kisTokens = pgTable(
  "kis_tokens",
  {
    id: integer("id").primaryKey(),
    accessToken: text("access_token").notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("single_row_check", sql`id = 1`),
  ]
);

// 6. ì¤ìê° KIS OpenAPI ë°ì´í° ìºì ìí°í° (Mock Data ë°°ì ì© ì¥ì¸ ìê° ì¤ì¸ì ì¢ê° ê³µì  ìºì)
export const kisCache = pgTable(
  "kis_cache",
  {
    key: text("key").primaryKey(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

export const kisSignalSnapshots = pgTable("kis_signal_snapshots", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(),
  code: text("code").notNull(),
  signalType: text("signal_type").notNull(),
  status: text("status").notNull(),
  source: text("source").notNull().default("KIS"),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  payload: jsonb("payload").notNull().default({}),
  rawPayload: text("raw_payload").notNull().default(""),
}, (table) => [
  index("kis_signal_snapshots_lookup_idx").on(table.market, table.code, table.signalType, table.observedAt),
  index("kis_signal_snapshots_fetched_idx").on(table.fetchedAt),
]);

export const kisRealtimeEvents = pgTable("kis_realtime_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(),
  code: text("code").notNull(),
  channel: text("channel").notNull(),
  trId: text("tr_id").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  payload: jsonb("payload").notNull().default({}),
  rawPayload: text("raw_payload").notNull().default(""),
}, (table) => [
  index("kis_realtime_events_lookup_idx").on(table.market, table.code, table.channel, table.observedAt),
  index("kis_realtime_events_observed_idx").on(table.observedAt),
]);

// 8. ê´ë¦¬ì KIS ìì²­ ì¤ì  ì ì¥ì
export const kisApiConfigs = pgTable(
  "kis_api_configs",
  {
    key: text("key").primaryKey(),
    config: jsonb("config").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  }
);

/** Canonical instrument membership for the turnover-trend watchlist. */
export const usTurnoverWatchlist = pgTable("us_turnover_watchlist", {
  instrumentId: bigint("instrument_id", { mode: "number" }).primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usTurnoverWatchlistAlertState = pgTable("us_turnover_watchlist_alert_state", {
  instrumentId: bigint("instrument_id", { mode: "number" }).primaryKey(),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  lastFingerprint: text("last_fingerprint"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const marketRssArticles = pgTable(
  "market_rss_articles",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    normalizedSummary: text("normalized_summary").notNull().default(""),
    content: text("content").notNull().default(""),
    rawPayload: text("raw_payload"),
    rssTimestampPrecision: text("rss_timestamp_precision").notNull().default("UNKNOWN"),
    rssPublishedDate: text("rss_published_date"),
    sourceSnapshotId: bigint("source_snapshot_id", { mode: "number" }),
    detectedTicker: text("detected_ticker"),
    eventDirection: text("event_direction").notNull().default("NEUTRAL"),
    matchedTerms: text("matched_terms").array().notNull().default(sql`'{}'::text[]`),
    financingAmountUsd: doublePrecision("financing_amount_usd"),
    dilutionRisk: text("dilution_risk"),
    link: text("link").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    translatedTitle: text("translated_title"),
    translationCandidateTitle: text("translation_candidate_title"),
    translatedSummary: text("translated_summary"),
    translatedContent: text("translated_content"),
    translationProvider: text("translation_provider"),
    translationSourceLanguage: text("translation_source_language").notNull().default("en"),
    translationTargetLanguage: text("translation_target_language").notNull().default("ko"),
    translationCharCount: integer("translation_char_count").notNull().default(0),
    translationSkippedReason: text("translation_skipped_reason"),
    translationTranslatedAt: timestamp("translation_translated_at", { withTimezone: true }),
    translationAttemptedAt: timestamp("translation_attempted_at", { withTimezone: true }),
    category: text("category").notNull().default("GENERAL"),
    priority: integer("priority").notNull().default(20),
    notifyEligible: boolean("notify_eligible").notNull().default(true),
    isBacklog: boolean("is_backlog").notNull().default(false),
    translationStatus: text("translation_status").notNull().default("PENDING"),
    translationFallback: boolean("translation_fallback").notNull().default(false),
    translationAttempts: integer("translation_attempts").notNull().default(0),
    translationError: text("translation_error"),
    notificationStatus: text("notification_status").notNull().default("PENDING"),
    notificationAttempts: integer("notification_attempts").notNull().default(0),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("market_rss_articles_source_external_unique").on(table.source, table.externalId),
    index("market_rss_articles_notification_idx").on(table.notificationStatus, table.createdAt),
    index("market_rss_articles_published_retention_idx").on(table.publishedAt),
    index("market_rss_articles_null_published_retention_idx").on(table.createdAt).where(sql`${table.publishedAt} IS NULL`),
  ],
);

export const marketRssBullishArticles = pgTable(
  "market_rss_bullish_articles",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    sourceArticleId: bigint("source_article_id", { mode: "number" }),
    title: text("title").notNull(),
    translatedTitle: text("translated_title"),
    summary: text("summary").notNull().default(""),
    translatedSummary: text("translated_summary"),
    content: text("content").notNull().default(""),
    link: text("link").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ticker: text("ticker"),
    category: text("category").notNull(),
    direction: text("direction").notNull(),
    matchedTerms: text("matched_terms").array().notNull().default(sql`'{}'::text[]`),
    priority: integer("priority").notNull().default(0),
    financingAmountUsd: doublePrecision("financing_amount_usd"),
    dilutionRisk: text("dilution_risk"),
    translationStatus: text("translation_status").notNull().default("PENDING"),
    translationFallback: boolean("translation_fallback").notNull().default(false),
    translationError: text("translation_error"),
    analyzedAt: timestamp("analyzed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("market_rss_bullish_source_external_unique").on(table.source, table.externalId),
    uniqueIndex("market_rss_bullish_source_article_unique").on(table.sourceArticleId),
    index("market_rss_bullish_published_idx").on(table.publishedAt, table.priority),
    index("market_rss_bullish_articles_null_published_retention_idx").on(table.createdAt).where(sql`${table.publishedAt} IS NULL`),
  ],
);

/** Content-addressed archive of the exact RSS response returned by a source. */
export const marketRssFetchSnapshots = pgTable(
  "market_rss_fetch_snapshots",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    source: text("source").notNull(),
    url: text("url").notNull(),
    status: integer("status").notNull(),
    responseHeaders: jsonb("response_headers").notNull().default({}),
    rawPayload: text("raw_payload").notNull(),
    contentHash: text("content_hash").notNull(),
    itemCount: integer("item_count").notNull().default(0),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("market_rss_fetch_source_hash_unique").on(table.source, table.contentHash), index("market_rss_fetch_fetched_idx").on(table.source, table.fetchedAt)],
);

export const featureModuleSettings = pgTable("feature_module_settings", {
  moduleKey: text("module_key").primaryKey(),
  settings: jsonb("settings").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usInstrumentUniverseCandles = pgTable("us_instrument_universe_candles", {
  id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), timeframe: text("timeframe").notNull().default("D"), candleDate: text("candle_date").notNull(), periodEndDate: text("period_end_date"), candleTime: timestamp("candle_time", { withTimezone: true }), open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"), priceSign: text("price_sign"), priceDiff: doublePrecision("price_diff"), changeRate: doublePrecision("change_rate"), tradingValue: doublePrecision("trading_value"), rawPayload: text("raw_payload").notNull().default(""), source: text("source").notNull().default("KIS"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("us_instrument_universe_candles_unique").on(table.market, table.code, table.timeframe, table.candleDate), index("us_instrument_universe_candles_lookup_idx").on(table.market, table.code, table.timeframe, table.candleDate), index("us_instrument_universe_candles_refresh_idx").on(table.timeframe, table.fetchedAt, table.market, table.code), index("us_instrument_universe_candles_latest_date_idx").on(table.timeframe, table.candleDate)]);

export const krInstrumentUniverseCandles = pgTable("kr_instrument_universe_candles", {
  id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), timeframe: text("timeframe").notNull().default("D"), candleDate: text("candle_date").notNull(), candleTime: timestamp("candle_time", { withTimezone: true }), open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"), tradingValue: doublePrecision("trading_value"), rawPayload: text("raw_payload").notNull().default(""), source: text("source").notNull().default("KIS"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("kr_instrument_universe_candles_unique").on(table.market, table.code, table.timeframe, table.candleDate), index("kr_instrument_universe_candles_lookup_idx").on(table.market, table.code, table.timeframe, table.candleDate), index("kr_instrument_universe_candles_refresh_idx").on(table.timeframe, table.fetchedAt, table.market, table.code), index("kr_instrument_universe_candles_latest_date_idx").on(table.timeframe, table.candleDate)]);

export const usRecentDailyCandles = pgTable("us_recent_daily_candles", {
  market: text("market").notNull(), code: text("code").notNull(), timeframe: text("timeframe").notNull().default("D"), candleDate: text("candle_date").notNull(),
  open: numeric("open"), high: numeric("high"), low: numeric("low"), close: numeric("close"), volume: numeric("volume"), tradingValue: numeric("trading_value"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
}, (table) => [primaryKey({ columns: [table.market, table.code, table.candleDate], name: "us_recent_daily_candles_pkey" })]);

export const krRecentDailyCandles = pgTable("kr_recent_daily_candles", {
  market: text("market").notNull(), code: text("code").notNull(), timeframe: text("timeframe").notNull().default("D"), candleDate: text("candle_date").notNull(),
  open: numeric("open"), high: numeric("high"), low: numeric("low"), close: numeric("close"), volume: numeric("volume"), tradingValue: doublePrecision("trading_value"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
}, (table) => [primaryKey({ columns: [table.market, table.code, table.candleDate], name: "kr_recent_daily_candles_pkey" })]);

export const publicDailyExportCandleSummaries = pgTable("public_daily_export_candle_summaries", {
  market: text("market").notNull(), code: text("code").notNull(),
  compactCandles: json("compact_candles").notNull(), compactCandleColumns: json("compact_candle_columns").notNull(), fullCandles: json("full_candles").notNull(),
  latestCandleDate: text("latest_candle_date").notNull(), dataUpdatedAt: timestamp("data_updated_at", { withTimezone: true }).notNull(),
  returnedCount: integer("returned_count").notNull(),
}, (table) => [
  primaryKey({ columns: [table.market, table.code], name: "public_daily_export_candle_summaries_pkey" }),
  check("public_daily_export_candle_summaries_returned_count_check", sql`${table.returnedCount} BETWEEN 1 AND 20`),
  check("public_daily_export_candle_summaries_columns_check", sql`json_array_length(${table.compactCandleColumns}) = 8 AND json_array_length(${table.compactCandleColumns}->0) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->1) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->2) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->3) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->4) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->5) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->6) = ${table.returnedCount} AND json_array_length(${table.compactCandleColumns}->7) = ${table.returnedCount}`),
]);

export const krLatestDailyCandles = pgTable("kr_latest_daily_candles", {
  market: text("market").notNull(), code: text("code").notNull(), candleDate: text("candle_date").notNull(),
  open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("kr_latest_daily_candles_market_code_unique").on(table.market, table.code), index("kr_latest_daily_candles_date_idx").on(table.candleDate)]);

export const usLatestDailyCandles = pgTable("us_latest_daily_candles", {
  market: text("market").notNull(), code: text("code").notNull(), candleDate: text("candle_date").notNull(),
  open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("us_latest_daily_candles_market_code_unique").on(table.market, table.code), index("us_latest_daily_candles_date_idx").on(table.candleDate)]);

export const usObvDivergenceSnapshot = pgTable("us_obv_divergence_snapshot", {
  singleton: boolean("singleton").primaryKey().default(true),
  asOfDate: date("as_of_date", { mode: "string" }).notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
  scanStatus: text("scan_status").notNull(),
  universeCount: integer("universe_count").notNull(),
  evaluatedCount: integer("evaluated_count").notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

const makeKrUniverseTable = (tableName: string, uniqueName: string, enabledIndexName: string) => pgTable(tableName, {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(), code: text("code").notNull(), standardCode: text("standard_code").notNull().default(""), name: text("name").notNull().default(""), instrumentType: text("instrument_type").notNull().default("UNKNOWN"), securityGroupCode: text("security_group_code").notNull().default(""), marketCapScale: text("market_cap_scale").notNull().default(""), industryLargeCode: text("industry_large_code").notNull().default(""), industryMediumCode: text("industry_medium_code").notNull().default(""), industrySmallCode: text("industry_small_code").notNull().default(""), standardIndustryCode: text("standard_industry_code").notNull().default(""), standardIndustryName: text("standard_industry_name").notNull().default(""), etpProductClassCode: text("etp_product_class_code").notNull().default(""), preferredClassCode: text("preferred_class_code").notNull().default(""), tradingHaltCode: text("trading_halt_code").notNull().default(""), liquidationCode: text("liquidation_code").notNull().default(""), managedIssueCode: text("managed_issue_code").notNull().default(""), enabled: boolean("enabled").notNull().default(true), isEtp: boolean("is_etp").notNull().default(false), isWarrant: boolean("is_warrant").notNull().default(false), isPreferred: boolean("is_preferred").notNull().default(false), isSuspended: boolean("is_suspended").notNull().default(false), sourceFile: text("source_file").notNull(), rawPayload: text("raw_payload").notNull().default(""), firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(), lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(), missingRuns: integer("missing_runs").notNull().default(0), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex(uniqueName).on(table.market, table.code), index(enabledIndexName).on(table.enabled, table.market, table.code)]);

export const krCommonStockUniverse = makeKrUniverseTable("kr_common_stock_universe", "kr_common_stock_universe_market_code_unique", "kr_common_stock_universe_enabled_idx");
export const krSpecialInstrumentUniverse = makeKrUniverseTable("kr_special_instrument_universe", "kr_special_instrument_universe_market_code_unique", "kr_special_instrument_universe_enabled_idx");

export const krInstrumentUniverse = pgTable("kr_instrument_universe", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(), code: text("code").notNull(), standardCode: text("standard_code").notNull().default(""), name: text("name").notNull().default(""), instrumentType: text("instrument_type").notNull().default("UNKNOWN"), securityGroupCode: text("security_group_code").notNull().default(""), marketCapScale: text("market_cap_scale").notNull().default(""), industryLargeCode: text("industry_large_code").notNull().default(""), industryMediumCode: text("industry_medium_code").notNull().default(""), industrySmallCode: text("industry_small_code").notNull().default(""), etpProductClassCode: text("etp_product_class_code").notNull().default(""), preferredClassCode: text("preferred_class_code").notNull().default(""), tradingHaltCode: text("trading_halt_code").notNull().default(""), liquidationCode: text("liquidation_code").notNull().default(""), managedIssueCode: text("managed_issue_code").notNull().default(""), enabled: boolean("enabled").notNull().default(true), isEtp: boolean("is_etp").notNull().default(false), isWarrant: boolean("is_warrant").notNull().default(false), isPreferred: boolean("is_preferred").notNull().default(false), isSuspended: boolean("is_suspended").notNull().default(false), sourceFile: text("source_file").notNull(), rawPayload: text("raw_payload").notNull().default(""), firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(), lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(), missingRuns: integer("missing_runs").notNull().default(0), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("kr_instrument_universe_market_code_unique").on(table.market, table.code), index("kr_instrument_universe_enabled_idx").on(table.enabled, table.market, table.code)]);

const makeUsUniverseTable = (tableName: string, uniqueName: string, enabledIndexName: string) => pgTable(tableName, {
  id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), realtimeSymbol: text("realtime_symbol").notNull().default(""), name: text("name").notNull().default(""), englishName: text("english_name").notNull().default(""), instrumentType: text("instrument_type").notNull().default("UNKNOWN"), securityType: text("security_type").notNull().default(""), etpType: text("etp_type").notNull().default(""), currency: text("currency").notNull().default(""), countryCode: text("country_code").notNull().default(""), industryCode: text("industry_code").notNull().default(""), isEtf: boolean("is_etf").notNull().default(false), isLeveraged: boolean("is_leveraged").notNull().default(false), isInverse: boolean("is_inverse").notNull().default(false), isWarrant: boolean("is_warrant").notNull().default(false), isDerivative: boolean("is_derivative").notNull().default(false), isDr: boolean("is_dr").notNull().default(false), enabled: boolean("enabled").notNull().default(true), sourceFile: text("source_file").notNull(), rawPayload: text("raw_payload").notNull().default(""), firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(), lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(), missingRuns: integer("missing_runs").notNull().default(0), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex(uniqueName).on(table.market, table.code), index(enabledIndexName).on(table.enabled, table.market, table.code)]);

export const usCommonStockUniverse = makeUsUniverseTable("us_common_stock_universe", "us_common_stock_universe_market_code_unique", "us_common_stock_universe_enabled_idx");
export const usSpecialInstrumentUniverse = makeUsUniverseTable("us_special_instrument_universe", "us_special_instrument_universe_market_code_unique", "us_special_instrument_universe_enabled_idx");
// Compatibility view retained under the historical name; reads are valid, writes must target a split table.
export const usInstrumentUniverse = makeUsUniverseTable("us_instrument_universe", "us_instrument_universe_market_code_unique", "us_instrument_universe_enabled_idx");

export const instrumentUniverseSyncRuns = pgTable("instrument_universe_sync_runs", { id: bigserial("id", { mode: "number" }).primaryKey(), scope: text("scope").notNull(), sourceDirectory: text("source_directory").notNull(), status: text("status").notNull(), sourceCount: integer("source_count").notNull().default(0), insertedCount: integer("inserted_count").notNull().default(0), updatedCount: integer("updated_count").notNull().default(0), deactivatedCount: integer("deactivated_count").notNull().default(0), excludedCount: integer("excluded_count").notNull().default(0), errorCount: integer("error_count").notNull().default(0), errorSummary: text("error_summary"), startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(), completedAt: timestamp("completed_at", { withTimezone: true }) });
export const instrumentFundamentalSnapshots = pgTable("instrument_fundamental_snapshots", { id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), name: text("name").notNull().default(""), price: doublePrecision("price"), changeRate: doublePrecision("change_rate"), open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), volume: doublePrecision("volume"), tradingValue: doublePrecision("trading_value"), marketCap: doublePrecision("market_cap"), listedShares: doublePrecision("listed_shares"), currency: text("currency"), source: text("source").notNull(), rawPayload: text("raw_payload").notNull().default(""), observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow() }, (table) => [uniqueIndex("instrument_fundamental_snapshots_market_code_unique").on(table.market, table.code), index("instrument_fundamental_snapshots_fetched_idx").on(table.fetchedAt)]);
export const instrumentFundamentalHistory = pgTable("instrument_fundamental_history", { id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), name: text("name").notNull().default(""), price: doublePrecision("price"), changeRate: doublePrecision("change_rate"), open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), volume: doublePrecision("volume"), tradingValue: doublePrecision("trading_value"), marketCap: doublePrecision("market_cap"), listedShares: doublePrecision("listed_shares"), currency: text("currency"), source: text("source").notNull(), rawPayload: text("raw_payload").notNull().default(""), observedAt: timestamp("observed_at", { withTimezone: true }).notNull(), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull() }, (table) => [uniqueIndex("instrument_fundamental_history_market_code_observed_unique").on(table.market, table.code, table.observedAt), index("instrument_fundamental_history_lookup_idx").on(table.market, table.code, table.observedAt)]);

export const usPriceDetailCache = pgTable("us_price_detail_cache", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(),
  code: text("code").notNull(),
  status: integer("status").notNull(),
  parsed: jsonb("parsed").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("us_price_detail_cache_market_code_unique").on(table.market, table.code), index("us_price_detail_cache_fetched_idx").on(table.fetchedAt)]);

export const usNewsTickerExchangeCache = pgTable("us_news_ticker_exchange_cache", {
  ticker: text("ticker").primaryKey(),
  market: text("market").notNull(),
  instrumentId: bigint("instrument_id", { mode: "number" }),
  validatedAt: timestamp("validated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const krMinuteCandles = pgTable("kr_minute_candles", {
  market: text("market").notNull(), code: text("code").notNull(), candleDate: text("candle_date").notNull(), candleTime: text("candle_time").notNull(),
  open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"), source: text("source").notNull().default("KIS"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("kr_minute_candles_pk").on(table.market, table.code, table.candleDate, table.candleTime), index("kr_minute_candles_lookup_idx").on(table.market, table.code, table.candleDate, table.candleTime)]);

export const krMinuteFetchLogs = pgTable("kr_minute_fetch_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(), code: text("code").notNull(), requestDate: text("request_date").notNull(), requestTime: text("request_time").notNull(),
  httpStatus: integer("http_status"), responseCode: text("response_code"), responseMessage: text("response_message"), responseCount: integer("response_count"),
  requestUrl: text("request_url").notNull(), rawPayload: text("raw_payload").notNull().default(""), parsedPayload: text("parsed_payload").notNull().default(""),
  ok: boolean("ok").notNull().default(false), error: text("error"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("kr_minute_fetch_logs_lookup_idx").on(table.market, table.code, table.fetchedAt)]);

export const usMinuteCandles = pgTable("us_minute_candles", {
  market: text("market").notNull(), code: text("code").notNull(), candleDate: text("candle_date").notNull(), candleTime: text("candle_time").notNull(),
  open: doublePrecision("open"), high: doublePrecision("high"), low: doublePrecision("low"), close: doublePrecision("close"), volume: doublePrecision("volume"), source: text("source").notNull().default("KIS"), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("us_minute_candles_pk").on(table.market, table.code, table.candleDate, table.candleTime), index("us_minute_candles_lookup_idx").on(table.market, table.code, table.candleDate, table.candleTime)]);

export const usNewsRadarEvents = pgTable("us_news_radar_events", {
  externalId: text("external_id").primaryKey(),
  ticker: text("ticker").notNull(),
  market: text("market"),
  instrumentId: bigint("instrument_id", { mode: "number" }),
  title: text("title").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usBreakingNewsDiscordDeliveries = pgTable("us_breaking_news_discord_delivery", {
  externalId: text("external_id").primaryKey(),
  title: text("title").notNull(),
  source: text("source"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const automationRuns = pgTable("automation_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  moduleKey: text("module_key").notNull(),
  jobType: text("job_type").notNull().default("FEATURE"),
  market: text("market"),
  timeframe: text("timeframe"),
  triggerType: text("trigger_type").notNull().default("AUTOMATION"),
  retryCount: integer("retry_count").notNull().default(0),
  durationMs: integer("duration_ms"),
  status: text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  summary: jsonb("summary").notNull().default({}),
  errorMessage: text("error_message"),
});

export const debugRunItems = pgTable("debug_run_items", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  runId: bigint("run_id", { mode: "number" }).notNull(),
  market: text("market"), code: text("code"), timeframe: text("timeframe"), status: text("status").notNull(),
  attemptCount: integer("attempt_count").notNull().default(0), startedAt: timestamp("started_at", { withTimezone: true }), completedAt: timestamp("completed_at", { withTimezone: true }), durationMs: integer("duration_ms"), errorCategory: text("error_category"), errorCode: text("error_code"), errorMessage: text("error_message"), metadata: jsonb("metadata").notNull().default({}),
}, (table) => [index("debug_run_items_run_idx").on(table.runId), index("debug_run_items_error_idx").on(table.status, table.completedAt)]);

export const automationNotificationDeliveries = pgTable("automation_notification_deliveries", {
  moduleKey: text("module_key").notNull(), deliveryDate: text("delivery_date").notNull(), status: text("status").notNull().default("PENDING"), attempts: integer("attempts").notNull().default(0), sentAt: timestamp("sent_at", { withTimezone: true }), lastError: text("last_error"), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("automation_notification_deliveries_pk").on(table.moduleKey, table.deliveryDate)]);

export const discordDeliveryQueue = pgTable("discord_delivery_queue", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  externalId: text("external_id").notNull().unique(),
  channelKey: text("channel_key").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default("PENDING"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const instrumentCandleCacheFailures = pgTable("instrument_candle_cache_failures", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  market: text("market").notNull(),
  code: text("code").notNull(),
  timeframe: text("timeframe").notNull(),
  error: text("error").notNull(),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("instrument_candle_cache_failures_lookup_idx").on(table.market, table.code, table.timeframe, table.observedAt), index("instrument_candle_cache_failures_recent_idx").on(table.observedAt)]);

export const secCompanies = pgTable("sec_companies", {
  cik: text("cik").primaryKey(), name: text("name").notNull(), tickers: text("tickers").array().notNull().default(sql`'{}'::text[]`), exchanges: text("exchanges").array().notNull().default(sql`'{}'::text[]`), sic: text("sic"), sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const instrumentCandleCacheRetries = pgTable("instrument_candle_cache_retries", {
  id: bigserial("id", { mode: "number" }).primaryKey(), market: text("market").notNull(), code: text("code").notNull(), timeframe: text("timeframe").notNull(), status: text("status").notNull().default("PENDING"), attempts: integer("attempts").notNull().default(0), nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(), lastError: text("last_error"), lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }), succeededAt: timestamp("succeeded_at", { withTimezone: true }), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("instrument_candle_cache_retries_key").on(table.market, table.code, table.timeframe), index("instrument_candle_cache_retries_due_idx").on(table.status, table.nextAttemptAt)]);

export const secSubmissions = pgTable("sec_submissions", {
  accession: text("accession").primaryKey(), cik: text("cik").notNull(), form: text("form").notNull(), filingDate: date("filing_date").notNull(), reportDate: date("report_date"), primaryDocument: text("primary_document").notNull().default(""), primaryDocDescription: text("primary_doc_description"), items: text("items"), acceptanceDateTime: text("acceptance_datetime"), filingUrl: text("filing_url").notNull(), rawPayload: jsonb("raw_payload").notNull().default({}), classifiedCategory: text("classified_category"), classifiedDirection: text("classified_direction"), classifiedScore: integer("classified_score"), matchedTerms: text("matched_terms").array().notNull().default(sql`'{}'::text[]`), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("sec_submissions_cik_filing_idx").on(table.cik, table.filingDate), index("sec_submissions_form_date_idx").on(table.form, table.filingDate), index("sec_submissions_filing_accession_idx").on(table.filingDate, table.accession)]);

/** Content-addressed archive for full SEC JSON responses (submissions/facts). */
export const secSourceSnapshots = pgTable("sec_source_snapshots", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  sourceType: text("source_type").notNull(),
  sourceKey: text("source_key").notNull(),
  url: text("url").notNull(),
  status: integer("status").notNull(),
  responseHeaders: jsonb("response_headers").notNull().default({}),
  rawPayload: text("raw_payload").notNull(),
  contentHash: text("content_hash").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("sec_source_snapshot_key_hash_unique").on(table.sourceType, table.sourceKey, table.contentHash), index("sec_source_snapshot_fetched_idx").on(table.sourceType, table.fetchedAt)]);

export const secFilingEvents = pgTable("sec_filing_events", {
  accession: text("accession").primaryKey(), cik: text("cik").notNull(), category: text("category").notNull(), direction: text("direction").notNull(), score: integer("score").notNull(), matchedTerms: text("matched_terms").array().notNull().default(sql`'{}'::text[]`), bodyExcerpt: text("body_excerpt").notNull().default(""), financingAmountUsd: doublePrecision("financing_amount_usd"), dilutionRisk: text("dilution_risk"), insiderAction: text("insider_action"), discordStatus: text("discord_status").notNull().default("PENDING"), discordSentAt: timestamp("discord_sent_at", { withTimezone: true }), lastError: text("last_error"), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Long-lived event identity that links existing SEC/RSS records without replacing them. */
export const stockmanEvents = pgTable("stockman_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  identityKey: text("identity_key").notNull(),
  ticker: text("ticker"),
  cik: text("cik"),
  accessionNumber: text("accession_number"),
  relatedEventId: bigint("related_event_id", { mode: "number" }),
  eventType: text("event_type").notNull(),
  title: text("title").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  sourceType: text("source_type").notNull(),
  sourceUrl: text("source_url").notNull().default(""),
  verificationStatus: text("verification_status").notNull().default("UNVERIFIED"),
  eventStatus: text("event_status").notNull().default("ANNOUNCED"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("stockman_events_identity_key_unique").on(table.identityKey),
  index("stockman_events_ticker_published_idx").on(table.ticker, table.publishedAt),
  index("stockman_events_accepted_idx").on(table.acceptedAt),
]);

export const stockmanEventDocuments = pgTable("stockman_event_documents", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  eventId: bigint("event_id", { mode: "number" }).notNull().references(() => stockmanEvents.id),
  source: text("source").notNull(),
  externalId: text("external_id").notNull(),
  documentType: text("document_type").notNull(),
  cik: text("cik"),
  accessionNumber: text("accession_number"),
  exhibitNumber: text("exhibit_number"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  sourceUrl: text("source_url").notNull().default(""),
  contentHash: text("content_hash"),
  storageReference: text("storage_reference"),
  verificationStatus: text("verification_status").notNull().default("UNVERIFIED"),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("stockman_event_documents_source_external_unique").on(table.source, table.externalId),
  index("stockman_event_documents_event_idx").on(table.eventId, table.createdAt),
]);

export const stockmanEventAnalyses = pgTable("stockman_event_analyses", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  eventId: bigint("event_id", { mode: "number" }).notNull().references(() => stockmanEvents.id),
  analysisVersion: text("analysis_version").notNull(),
  revisionHash: text("revision_hash").notNull(),
  bullishGrade: text("bullish_grade").notNull(),
  bullishReason: text("bullish_reason").notNull().default(""),
  bearishReason: text("bearish_reason").notNull().default(""),
  dilutionRisk: text("dilution_risk"),
  keyMetrics: jsonb("key_metrics").notNull().default({}),
  unknownFactors: jsonb("unknown_factors").notNull().default([]),
  analyzedAt: timestamp("analyzed_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("stockman_event_analyses_revision_unique").on(table.eventId, table.revisionHash),
  index("stockman_event_analyses_latest_idx").on(table.eventId, table.analyzedAt),
]);

export const stockmanEventHistory = pgTable("stockman_event_history", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  eventId: bigint("event_id", { mode: "number" }).notNull().references(() => stockmanEvents.id),
  changeType: text("change_type").notNull(),
  beforeState: jsonb("before_state"),
  afterState: jsonb("after_state").notNull(),
  reason: text("reason").notNull(),
  evidenceUrl: text("evidence_url"),
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("stockman_event_history_event_idx").on(table.eventId, table.changedAt)]);

/** Exact financial/share quantities are decimal strings at the application boundary. */
export const stockmanEventMetrics = pgTable("stockman_event_metrics", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  eventId: bigint("event_id", { mode: "number" }).notNull().references(() => stockmanEvents.id),
  metricKey: text("metric_key").notNull(),
  revisionHash: text("revision_hash").notNull(),
  amountValue: numeric("amount_value", { precision: 38, scale: 12 }),
  quantityValue: numeric("quantity_value", { precision: 38, scale: 12 }),
  currency: text("currency"),
  unit: text("unit"),
  asOfDate: date("as_of_date"),
  splitAdjustment: text("split_adjustment"),
  calculationFormula: text("calculation_formula"),
  calculationInputs: jsonb("calculation_inputs").notNull().default({}),
  sourceDocumentId: bigint("source_document_id", { mode: "number" }).references(() => stockmanEventDocuments.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("stockman_event_metrics_event_idx").on(table.eventId, table.metricKey)]);

export const dailyBollingerCacheRetries = pgTable("daily_bollinger_cache_retries", {
  id: bigserial("id", { mode: "number" }).primaryKey(), scope: text("scope").notNull(), zone: text("zone").notNull(), status: text("status").notNull().default("PENDING"), attempts: integer("attempts").notNull().default(0), nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(), lastError: text("last_error"), lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }), succeededAt: timestamp("succeeded_at", { withTimezone: true }), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("daily_bollinger_cache_retries_key").on(table.scope, table.zone),
  index("daily_bollinger_cache_retries_due_idx").on(table.status, table.nextAttemptAt),
  check("daily_bollinger_cache_retries_scope_check", sql`${table.scope} IN ('KR', 'US')`),
  check("daily_bollinger_cache_retries_zone_check", sql`${table.zone} IN ('LOWER_OR_BELOW', 'MIDDLE_TO_LOWER')`),
  check("daily_bollinger_cache_retries_status_check", sql`${table.status} IN ('PENDING', 'SUCCESS')`),
  check("daily_bollinger_cache_retries_attempts_check", sql`${table.attempts} >= 0`),
]);

/** Full SEC index/primary document captured for later AI analysis. */
export const secFilingDocuments = pgTable("sec_filing_documents", {
  accession: text("accession").primaryKey(),
  cik: text("cik").notNull(),
  form: text("form").notNull(),
  indexUrl: text("index_url").notNull(),
  primaryUrl: text("primary_url").notNull(),
  indexHtml: text("index_html").notNull().default(""),
  primaryHtml: text("primary_html").notNull().default(""),
  primaryText: text("primary_text").notNull().default(""),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  });

export const secCodexAnalysisQueue = pgTable("sec_codex_analysis_queue", {
  accession: text("accession").primaryKey(),
  status: text("status").notNull().default("PENDING"),
  attempts: integer("attempts").notNull().default(0),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  analyzedAt: timestamp("analyzed_at", { withTimezone: true }),
  result: jsonb("result"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("sec_codex_analysis_queue_status_idx").on(table.status, table.updatedAt)]);

export const secXbrlSnapshots = pgTable("sec_xbrl_snapshots", {
  cik: text("cik").primaryKey(), payload: jsonb("payload").notNull(), fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

export const secStockRisks = pgTable("sec_stock_risks", {
  market: text("market").notNull(),
  ticker: text("ticker").notNull(),
  companyName: text("company_name").notNull(),
  risk: jsonb("risk").notNull().default(sql`'{"schemaVersion":2,"items":[]}'::jsonb`),
  marketCapUsd: doublePrecision("market_cap_usd"),
  marketCapObservedAt: timestamp("market_cap_observed_at", { withTimezone: true }),
  secCik: text("sec_cik"),
  sourceAccessions: text("source_accessions").array().notNull().default(sql`'{}'::text[]`),
  sourceUrls: text("source_urls").array().notNull().default(sql`'{}'::text[]`),
  riskAsOf: date("risk_as_of"),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by").notNull().default("LOCAL_API"),
}, (table) => [primaryKey({ columns: [table.market, table.ticker], name: "sec_stock_risks_pkey" }), index("sec_stock_risks_ticker_idx").on(table.ticker)]);

export const intradayTurnoverObservations = pgTable("intraday_turnover_observations", {
  market: text("market").notNull(), code: text("code").notNull(), sessionDate: text("session_date").notNull(),
  bucketAt: timestamp("bucket_at", { withTimezone: true }).notNull(), observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  currency: text("currency").notNull(), price: doublePrecision("price"), volume: doublePrecision("volume"),
  sourceTradingValue: doublePrecision("source_trading_value"), minuteTradingValue: doublePrecision("minute_trading_value").notNull().default(0),
  minuteTradingValueSource: text("minute_trading_value_source").notNull().default("UNKNOWN"), marketCap: doublePrecision("market_cap"),
  marketCapObservedAt: timestamp("market_cap_observed_at", { withTimezone: true }), marketCapFetchedAt: timestamp("market_cap_fetched_at", { withTimezone: true }),
  rollingTradingValue: doublePrecision("rolling_trading_value").notNull().default(0), turnoverRatio: doublePrecision("turnover_ratio"),
  source: text("source").notNull().default("KIS"), sourcePayload: jsonb("source_payload").notNull().default(sql`'{}'::jsonb`),
}, (table) => [primaryKey({ columns: [table.market, table.code, table.sessionDate, table.bucketAt], name: "intraday_turnover_observations_pkey" }), index("intraday_turnover_observations_lookup_idx").on(table.market, table.code, table.observedAt), index("intraday_turnover_observations_observed_idx").on(table.observedAt)]);
