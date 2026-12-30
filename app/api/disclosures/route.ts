import { NextResponse } from "next/server";
import { and, asc, count, desc, eq, gte, inArray, lt, or, sql, type SQLWrapper } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { commonStockEligibilitySql, filterActiveUsCommonStockRows } from "@/lib/instrument-eligibility";
import { filings, marketRssArticles, marketRssFetchSnapshots, secCompanies, secFilingEvents, secSubmissions } from "@/lib/schema";
import { disclosureCoverageQuery } from "@/lib/disclosure-coverage-query";
import { disclosureBatchPlan } from "@/lib/disclosure-batch-plan";
import { createDisclosureResponseTiming } from "@/lib/disclosure-response-timing";
import { hydrateDisclosureRssPage, hydrateDisclosureSecPage, projectDisclosureRssKey } from "@/lib/disclosure-page-hydration";
import { latestSecDisclosureSnapshot } from "@/lib/sec-disclosure-snapshot";
import { createRssTimeWindow, parseRssHours } from "@/lib/rss-time-window";
import { getSeoulDateKey } from "@/lib/seoul-date";
import { projectMarketRssSourceCoverage } from "@/lib/disclosure-source-coverage";

export const dynamic = "force-dynamic";

function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const year = match ? Number(match[1]) : 0;
  const month = match ? Number(match[2]) : 0;
  const day = match ? Number(match[3]) : 0;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  const valid = match !== null && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth && !Number.isNaN(start.getTime());
  return { start, end, valid };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestedHours = parseRssHours(url.searchParams.get("hours"));
  if (Number.isNaN(requestedHours)) return NextResponse.json({ ok: false, error: "INVALID_HOURS", allowed: { min: 1, max: 24 } }, { status: 400 });
  const hours = requestedHours ?? null;
  const requestedAsOf = url.searchParams.get("asOf");
  const parsedAsOf = requestedAsOf === null ? null : new Date(requestedAsOf);
  const parsedAsOfTime = parsedAsOf?.getTime();
  if (requestedAsOf !== null && (requestedHours === null || parsedAsOfTime == null || Number.isNaN(parsedAsOfTime) || parsedAsOf?.toISOString() !== requestedAsOf || parsedAsOfTime > Date.now())) {
    return NextResponse.json({ ok: false, error: "INVALID_AS_OF" }, { status: 400 });
  }
  const now = parsedAsOf ?? new Date();
  const date = url.searchParams.get("date") || getSeoulDateKey(now);
  const source = (url.searchParams.get("source") || "all").trim().toUpperCase();
  const searchQuery = (url.searchParams.get("q") ?? "").trim();
  if (Array.from(searchQuery).length > 120 || /[\u0000-\u001f\u007f]/.test(searchQuery)) {
    return NextResponse.json({ ok: false, error: "INVALID_QUERY", maxLength: 120 }, { status: 400 });
  }
  const requestedPage = url.searchParams.get("page");
  const requestedPageSize = url.searchParams.get("pageSize") || url.searchParams.get("limit");
  const allRows = requestedPage == null && requestedPageSize == null;
  const requestedPageNumber = Number(requestedPage || 1);
  const page = Number.isFinite(requestedPageNumber) ? Math.max(1, Math.trunc(requestedPageNumber)) : 1;
  const rawPageSize = Number(requestedPageSize || 200);
  const pageSize = Number.isFinite(rawPageSize) ? Math.min(Math.max(Math.trunc(rawPageSize), 1), 500) : 200;
  const offset = (page - 1) * pageSize;
  if (!allRows && (!Number.isSafeInteger(offset) || offset > 1_000_000)) return NextResponse.json({ ok: false, error: "PAGE_OUT_OF_RANGE" }, { status: 400 });
  const range = hours === null ? dayRange(date) : createRssTimeWindow(hours, now);
  if (hours === null && "valid" in range && !range.valid) return NextResponse.json({ ok: false, error: "INVALID_DATE" }, { status: 400 });
  const queryWindow = {
    kind: hours === null ? "KST_CALENDAR_DAY" as const : "ROLLING_HOURS" as const,
    from: range.start.toISOString(),
    to: range.end.toISOString(),
    endExclusive: true as const,
  };
  try {
    const timing = createDisclosureResponseTiming();
    const db = getDb();
    const response = await db.transaction(async (tx) => {
    const domesticSources = ["KRX_KIND", "NEWSIS", "MK", "HANKYUNG", "ETODAY"];
    const includeRss = source === "ALL" || source === "RSS" || source === "STOCKTITAN" || source === "NASDAQ" || source === "NASDAQ_TRADER" || source === "GLOBENEWSWIRE" || source === "SEC_EDGAR" || domesticSources.includes(source);
    const includeMarketRssRun = source === "ALL" || source === "RSS" || source === "STOCKTITAN" || source === "SEC_EDGAR" || source === "GLOBENEWSWIRE";
    const includeFilings = hours === null && (source === "ALL" || source === "DART");
    const includeSecSubmissions = hours === null && (source === "ALL" || source === "SEC");
    const includeDartRun = source === "ALL" || source === "DART";
    const includeSecRun = source === "ALL" || source === "SEC";
    const coverageModuleKeys = [
      ...(includeMarketRssRun ? ["market-rss"] : []),
      ...(includeDartRun ? ["dart-realtime"] : []),
      ...(includeSecRun ? ["sec-realtime"] : []),
    ];
    const containsText = (column: SQLWrapper) => sql<boolean>`position(lower(${searchQuery}) in lower(coalesce(${column}, ''))) > 0`;
    const rssTimeRange = and(gte(marketRssArticles.publishedAt, range.start), lt(marketRssArticles.publishedAt, range.end));
    const rssWindowWhere = hours === null
      ? or(
          and(eq(marketRssArticles.rssTimestampPrecision, "DATE"), eq(marketRssArticles.rssPublishedDate, date)),
          and(sql`${marketRssArticles.rssTimestampPrecision} <> 'DATE'`, rssTimeRange),
        )
      : and(rssTimeRange, eq(marketRssArticles.rssTimestampPrecision, "INSTANT"));
    const rssSearchWhere = searchQuery ? or(containsText(marketRssArticles.title), containsText(marketRssArticles.summary), containsText(marketRssArticles.content), containsText(marketRssArticles.detectedTicker)) : undefined;
    const filingSearchWhere = searchQuery ? or(containsText(filings.title), containsText(filings.summary), containsText(filings.company), containsText(filings.externalId)) : undefined;
    const secSearchWhere = searchQuery ? or(containsText(secSubmissions.accession), containsText(secSubmissions.cik), containsText(secSubmissions.form), containsText(secSubmissions.primaryDocDescription), containsText(secCompanies.name), sql<boolean>`position(lower(${searchQuery}) in lower(coalesce(array_to_string(${secCompanies.tickers}, ' '), ''))) > 0`, containsText(secFilingEvents.bodyExcerpt)) : undefined;
    const activeUsTickerSql = sql<boolean>`(
      ${marketRssArticles.detectedTicker} IS NULL
      OR ${marketRssArticles.detectedTicker} ~ '^[0-9]{6}$'
      OR EXISTS (
        SELECT 1 FROM us_common_stock_universe u
         WHERE (UPPER(u.code) = UPPER(${marketRssArticles.detectedTicker}) OR UPPER(u.realtime_symbol) = UPPER(${marketRssArticles.detectedTicker}))
           AND ${sql.raw(commonStockEligibilitySql("US", "u"))}
      )
    )`;
    const rssWhere = and(rssWindowWhere, activeUsTickerSql, source === "ALL" ? undefined : eq(marketRssArticles.source, source), rssSearchWhere);
    const filingWhere = and(eq(filings.source, "DART"), eq(filings.publishedDateSeoul, date), filingSearchWhere);
    const secSubmissionWhere = and(
      eq(secSubmissions.filingDate, date), secSearchWhere,
      sql<boolean>`EXISTS (
        SELECT 1 FROM sec_companies c CROSS JOIN LATERAL unnest(c.tickers) AS sec_ticker(ticker)
         JOIN us_common_stock_universe u ON UPPER(u.code) = UPPER(sec_ticker.ticker) OR UPPER(u.realtime_symbol) = UPPER(sec_ticker.ticker)
        WHERE c.cik = ${secSubmissions.cik}
          AND ${sql.raw(commonStockEligibilitySql("US", "u"))}
      )`,
    );
    const [rssCount, filingCount, secSubmissionCount, coverageRunRows] = await Promise.all([
      includeRss ? tx.select({ total: count() }).from(marketRssArticles).where(rssWhere) : [{ total: 0 }],
      includeFilings ? tx.select({ total: count() }).from(filings).where(filingWhere) : [{ total: 0 }],
      includeSecSubmissions ? tx.select({ total: count() }).from(secSubmissions).leftJoin(secCompanies, eq(secCompanies.cik, secSubmissions.cik)).leftJoin(secFilingEvents, eq(secFilingEvents.accession, secSubmissions.accession)).where(secSubmissionWhere) : [{ total: 0 }],
      coverageModuleKeys.length > 0 ? tx.execute<{
        module_key: string; id: string | number; status: string; started_at: string | Date; finished_at: string | Date | null; summary: unknown;
      }>(disclosureCoverageQuery(coverageModuleKeys, range.start, range.end)).then(({ rows }) => rows.map(row => ({
        moduleKey: row.module_key, id: Number(row.id), status: row.status, startedAt: new Date(row.started_at),
        finishedAt: row.finished_at === null ? null : new Date(row.finished_at), summary: row.summary,
      }))) : [],
    ]);
    timing.mark("counts");
    const latestRunByModule = new Map<string, (typeof coverageRunRows)[number]>();
    for (const run of coverageRunRows) if (!latestRunByModule.has(run.moduleKey)) latestRunByModule.set(run.moduleKey, run);
    const sourceCoverage = projectMarketRssSourceCoverage(latestRunByModule.get("market-rss") ?? null, source, latestRunByModule.get("dart-realtime") ?? null, latestRunByModule.get("sec-realtime") ?? null, queryWindow);
    const total = Number(rssCount[0]?.total ?? 0) + Number(filingCount[0]?.total ?? 0) + Number(secSubmissionCount[0]?.total ?? 0);
    type RssDisclosureRow = { id: number; sourceSnapshotId: number | null; rssTimestampPrecision: string; rssPublishedDate: string | null; source: string; externalId: string; title: string; summary: string; content: string; link: string; publishedAt: Date | null; detectedTicker: string | null; fetchedAt: Date | null };
    type FilingDisclosureRow = { id: number; source: string; externalId: string; title: string; summary: string; link: string; publishedAt: Date; filedAt: string; company: string; fetchedAt: Date | null };
    type SecDisclosureRow = { accession: string; cik: string; form: string; filingDate: string; primaryDocDescription: string | null; filingUrl: string; companyName: string | null; tickers: string[] | null; bodyExcerpt: string | null; snapshotId: string | null; fetchedAt: Date | null };
    const selectRssRows = () => tx.select({ id: marketRssArticles.id, sourceSnapshotId: marketRssArticles.sourceSnapshotId, rssTimestampPrecision: marketRssArticles.rssTimestampPrecision, rssPublishedDate: marketRssArticles.rssPublishedDate, source: marketRssArticles.source, externalId: marketRssArticles.externalId, title: marketRssArticles.title, summary: marketRssArticles.summary, content: marketRssArticles.content, link: marketRssArticles.link, publishedAt: marketRssArticles.publishedAt, detectedTicker: marketRssArticles.detectedTicker, fetchedAt: marketRssFetchSnapshots.fetchedAt }).from(marketRssArticles).leftJoin(marketRssFetchSnapshots, eq(marketRssArticles.sourceSnapshotId, marketRssFetchSnapshots.id));
    const readRssBatch = async (take: number, skip: number): Promise<RssDisclosureRow[]> => {
      if (!includeRss) return [];
      return selectRssRows().where(rssWhere)
        .orderBy(desc(marketRssArticles.publishedAt), asc(marketRssArticles.externalId), asc(marketRssArticles.source), asc(marketRssArticles.id)).limit(take).offset(skip);
    };
    // IDs come from readRssKeys in this same repeatable-read snapshot.
    // Hydration is reordered by the page IDs in hydrateDisclosureRssPage.
    const readRssByIds = async (ids: number[]): Promise<RssDisclosureRow[]> => {
      if (!includeRss || !ids.length) return [];
      return selectRssRows().where(inArray(marketRssArticles.id, ids));
    };
    const readRssKeys = async (take: number) => {
      if (!includeRss || take < 1) return [];
      return tx.select({
        id: marketRssArticles.id, source: marketRssArticles.source, externalId: marketRssArticles.externalId,
        rssTimestampPrecision: marketRssArticles.rssTimestampPrecision, rssPublishedDate: marketRssArticles.rssPublishedDate,
        publishedAt: marketRssArticles.publishedAt,
      }).from(marketRssArticles).where(rssWhere)
        .orderBy(desc(marketRssArticles.publishedAt), asc(marketRssArticles.externalId), asc(marketRssArticles.source), asc(marketRssArticles.id)).limit(take);
    };
    const readFilingBatch = async (take: number, skip: number): Promise<FilingDisclosureRow[]> => {
      if (!includeFilings) return [];
      return tx.select({ id: filings.id, source: filings.source, externalId: filings.externalId, title: filings.title, summary: filings.summary, link: filings.link, publishedAt: filings.publishedAt, filedAt: filings.publishedDateSeoul, company: filings.company, fetchedAt: sql<Date | null>`NULL::timestamptz`.as("fetchedAt") }).from(filings).where(filingWhere).orderBy(asc(filings.externalId)).limit(take).offset(skip);
    };
    const readSecBatch = async (take: number, skip: number, accessions?: string[]): Promise<SecDisclosureRow[]> => {
      if (!includeSecSubmissions) return [];
      const snapshot = latestSecDisclosureSnapshot(tx);
      return tx.select({
        accession: secSubmissions.accession,
        cik: secSubmissions.cik,
        form: secSubmissions.form,
        filingDate: secSubmissions.filingDate,
        primaryDocDescription: secSubmissions.primaryDocDescription,
        filingUrl: secSubmissions.filingUrl,
        companyName: secCompanies.name,
        tickers: secCompanies.tickers,
        bodyExcerpt: secFilingEvents.bodyExcerpt,
        snapshotId: snapshot.snapshotId,
        fetchedAt: snapshot.fetchedAt,
      }).from(secSubmissions)
        .leftJoin(secCompanies, eq(secCompanies.cik, secSubmissions.cik))
        .leftJoin(secFilingEvents, eq(secFilingEvents.accession, secSubmissions.accession))
        .leftJoinLateral(snapshot, sql`true`)
        .where(accessions ? inArray(secSubmissions.accession, accessions) : secSubmissionWhere)
        .orderBy(desc(secSubmissions.filingDate), asc(secSubmissions.accession))
        .limit(take).offset(skip);
    };
    const readSecKeys = async (take: number) => {
      if (!includeSecSubmissions || take < 1) return [];
      return tx.select({ accession: secSubmissions.accession, filingDate: secSubmissions.filingDate })
        .from(secSubmissions).leftJoin(secCompanies, eq(secCompanies.cik, secSubmissions.cik))
        .leftJoin(secFilingEvents, eq(secFilingEvents.accession, secSubmissions.accession))
        .where(secSubmissionWhere).orderBy(desc(secSubmissions.filingDate), asc(secSubmissions.accession)).limit(take);
    };
    let rssRows: Awaited<ReturnType<typeof readRssBatch>> = [];
    let rssKeys: Awaited<ReturnType<typeof readRssKeys>> = [];
    let filingRows: Awaited<ReturnType<typeof readFilingBatch>> = [];
    let secRows: Awaited<ReturnType<typeof readSecBatch>> = [];
    let secKeys: Awaited<ReturnType<typeof readSecKeys>> = [];
    if (allRows) {
      const counts = { rss: Number(rssCount[0]?.total ?? 0), filings: Number(filingCount[0]?.total ?? 0), sec: Number(secSubmissionCount[0]?.total ?? 0) };
      for (const batch of disclosureBatchPlan(counts)) {
        const [rssBatch, filingBatch, secBatch] = await Promise.all([
          batch.rss ? readRssBatch(batch.rss, batch.skip) : [],
          batch.filings ? readFilingBatch(batch.filings, batch.skip) : [],
          batch.sec ? readSecBatch(batch.sec, batch.skip) : [],
        ]);
        rssRows.push(...rssBatch);
        filingRows.push(...filingBatch);
        secRows.push(...secBatch);
      }
    } else {
      if (offset) {
        [rssKeys, filingRows, secKeys] = await Promise.all([readRssKeys(offset + pageSize), readFilingBatch(offset + pageSize, 0), readSecKeys(offset + pageSize)]);
      } else {
        [rssRows, filingRows, secRows] = await Promise.all([readRssBatch(pageSize, 0), readFilingBatch(pageSize, 0), readSecBatch(pageSize, 0)]);
      }
    }
    timing.mark("rows");
    const activeRssTickerRows = await filterActiveUsCommonStockRows(
      rssRows.filter((row) => row.detectedTicker && /^[A-Z][A-Z0-9.-]{0,14}$/i.test(row.detectedTicker)),
      { codeOf: (row) => row.detectedTicker, allowAnyMarketMatch: true },
    );
    const activeRssTickers = new Set(activeRssTickerRows.map((row) => row.detectedTicker?.toUpperCase()));
    rssRows = rssRows.filter((row) => !row.detectedTicker || !/^[A-Z][A-Z0-9.-]{0,14}$/i.test(row.detectedTicker) || activeRssTickers.has(row.detectedTicker.toUpperCase()));
    const mapRss = (row: RssDisclosureRow) => {
      const { rssTimestampPrecision, rssPublishedDate, ...publicRow } = row;
      const sortBasis = row.publishedAt && rssTimestampPrecision === "INSTANT" ? "PUBLISHED_INSTANT" as const : "UNKNOWN" as const;
      const isUsTicker = Boolean(row.detectedTicker && /^[A-Z][A-Z0-9.-]{0,14}$/i.test(row.detectedTicker));
      return { ...publicRow, id: `${row.source}:${row.externalId}`, sourceSnapshotId: row.sourceSnapshotId === null ? null : String(row.sourceSnapshotId), sourceType: "RSS" as const, publishedAt: rssTimestampPrecision === "INSTANT" ? row.publishedAt : null, filedAt: rssPublishedDate, filedAtPrecision: rssTimestampPrecision === "DATE" ? "DATE" as const : "UNKNOWN" as const, sortBasis, companyNames: [], tickers: row.detectedTicker && (!isUsTicker || activeRssTickers.has(row.detectedTicker.toUpperCase())) ? [row.detectedTicker] : [], contentStatus: row.content ? "FULL" as const : "METADATA_ONLY" as const };
    };
    const activeSecTickerRows = await filterActiveUsCommonStockRows(
      secRows.flatMap((row) => (row.tickers ?? []).map((ticker) => ({ accession: row.accession, ticker }))),
      { codeOf: (row) => row.ticker, allowAnyMarketMatch: true },
    );
    const activeSecTickersByAccession = new Map<string, Set<string>>();
    for (const row of activeSecTickerRows) {
      const tickers = activeSecTickersByAccession.get(row.accession) ?? new Set<string>();
      tickers.add(row.ticker.toUpperCase());
      activeSecTickersByAccession.set(row.accession, tickers);
    }
    secRows = secRows.flatMap((row) => {
      const activeTickers = activeSecTickersByAccession.get(row.accession);
      return activeTickers?.size ? [{ ...row, tickers: (row.tickers ?? []).filter((ticker) => activeTickers.has(ticker.toUpperCase())) }] : [];
    });
    const mapSec = (row: SecDisclosureRow) => ({ id: `SEC:${row.accession}`, source: "SEC", sourceType: "SEC_EDGAR" as const, externalId: row.accession, title: row.primaryDocDescription || row.form, summary: null, content: row.bodyExcerpt || null, contentStatus: row.bodyExcerpt ? "EXCERPT" as const : "METADATA_ONLY" as const, link: row.filingUrl, publishedAt: null, filedAt: row.filingDate, filedAtPrecision: "DATE" as const, sortBasis: "FILED_DATE" as const, fetchedAt: row.fetchedAt, sourceSnapshotId: row.snapshotId, companyNames: row.companyName ? [row.companyName] : [], tickers: (row.tickers || []).filter((ticker) => activeSecTickersByAccession.get(row.accession)?.has(ticker.toUpperCase())), formType: row.form });
    const merged = [
      ...rssRows.map(mapRss),
      ...rssKeys.map(projectDisclosureRssKey),
      ...filingRows.map(row => ({ ...row, id: `${row.source}:${row.externalId}`, sourceSnapshotId: null, publishedAt: null, sourceType: "DART" as const, filedAtPrecision: "DATE" as const, sortBasis: "FILED_DATE" as const, companyNames: [row.company], tickers: [], content: null, contentStatus: "METADATA_ONLY" as const })),
      ...secRows.map(mapSec),
      ...secKeys.map(row => ({ id: `SEC:${row.accession}`, source: "SEC", sourceType: "SEC_EDGAR" as const, externalId: row.accession, filedAt: row.filingDate, publishedAt: null, fetchedAt: null, sortBasis: "FILED_DATE" as const })),
    ];
    type SortableDisclosure = { sortBasis: string; filedAt: string | null; publishedAt: Date | null; fetchedAt: Date | null };
    const sortValue = (item: SortableDisclosure) => item.sortBasis === "FILED_DATE"
      ? item.filedAt ? new Date(`${item.filedAt}T00:00:00Z`).getTime() : Number.NEGATIVE_INFINITY
      : item.sortBasis === "PUBLISHED_INSTANT"
        ? item.publishedAt?.getTime() ?? Number.NEGATIVE_INFINITY
        : item.sortBasis === "VERIFIED_FETCH_INSTANT"
          ? item.fetchedAt?.getTime() ?? Number.NEGATIVE_INFINITY
          : Number.NEGATIVE_INFINITY;
    merged.sort((a, b) => {
      const rank = (basis: string) => basis === "PUBLISHED_INSTANT" ? 0 : basis === "FILED_DATE" ? 1 : basis === "VERIFIED_FETCH_INSTANT" ? 2 : 3;
      const basisDifference = rank(a.sortBasis) - rank(b.sortBasis);
      if (basisDifference) return basisDifference;
      return sortValue(b) - sortValue(a) || a.source.localeCompare(b.source) || a.externalId.localeCompare(b.externalId);
    });
    let items = allRows ? merged : merged.slice(offset, offset + pageSize);
    if (!allRows && offset && rssKeys.length) {
      items = await hydrateDisclosureRssPage(items, rssKeys, async ids => {
        const full = await readRssByIds(ids);
        return full.map(mapRss);
      });
    }
    if (!allRows && offset && secKeys.length) {
      items = await hydrateDisclosureSecPage(items, secKeys.map(row => row.accession), async accessions =>
        (await readSecBatch(accessions.length, 0, accessions)).map(mapSec));
    }
    timing.mark("hydrate");
    const result = NextResponse.json({ ok: true, queryStatus: total === 0 ? "NO_MATCHING_STORED_ROWS" : "DB_QUERY_COMPLETE", sourceCoverage, date: hours === null ? date : null, displayTimezone: "Asia/Seoul", queryWindow, window: hours === null ? null : { hours, from: range.start.toISOString(), to: range.end.toISOString() }, source, q: searchQuery || null, sort: "timestamp_precision_group_desc", sortTieBreak: "source_externalId_asc", page: allRows ? null : page, pageSize: allRows ? null : pageSize, items, total, hasMore: allRows ? false : offset + items.length < total });
    timing.mark("render");
    return result;
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    response.headers.set("server-timing", timing.header());
    return response;
  } catch (error) {
    console.error("[API /disclosures] Error:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "DISCLOSURES_UNAVAILABLE" }, { status: 503 });
  }
}
