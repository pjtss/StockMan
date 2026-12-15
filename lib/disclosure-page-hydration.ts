type RssKey = { id: number; source: string; externalId: string };
type PageItem = { id: string; sourceType: string };

export async function hydrateDisclosureRssPage<T extends PageItem>(
  items: T[], keys: RssKey[], load: (ids: number[]) => Promise<T[]>,
): Promise<T[]> {
  const wanted = new Set(items.filter(item => item.sourceType === "RSS").map(item => item.id));
  if (!wanted.size) return items;
  const ids = keys.filter(key => wanted.has(`${key.source}:${key.externalId}`)).map(key => key.id);
  if (ids.length !== wanted.size) throw new Error("DISCLOSURE_RSS_KEY_MISSING");
  const full = await load(ids);
  const byId = new Map(full.map(item => [item.id, item]));
  return items.map(item => {
    if (item.sourceType !== "RSS") return item;
    const hydrated = byId.get(item.id);
    if (!hydrated) throw new Error("DISCLOSURE_RSS_ROW_MISSING");
    return hydrated;
  });
}

export type DisclosureRssPageKey = RssKey & {
  rssTimestampPrecision: string; rssPublishedDate: string | null; publishedAt: Date | null;
};

/** Keep only the fields required for merging until selected rows are hydrated. */
export function projectDisclosureRssKey(key: DisclosureRssPageKey) {
  const instant = key.rssTimestampPrecision === "INSTANT";
  return {
    id: key.source + ":" + key.externalId, source: key.source, externalId: key.externalId,
    sourceType: "RSS" as const, publishedAt: instant ? key.publishedAt : null,
    filedAt: key.rssPublishedDate, fetchedAt: null,
    sortBasis: instant && key.publishedAt ? "PUBLISHED_INSTANT" as const : "UNKNOWN" as const,
  };
}
