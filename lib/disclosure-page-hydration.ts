type RssKey = { id: number; source: string; externalId: string };
type PageItem = { id: string; sourceType: string };

async function hydratePage<T extends PageItem, K>(
  items: T[], sourceType: string, keys: Array<{ publicId: string; key: K }>, load: (keys: K[]) => Promise<T[]>,
): Promise<T[]> {
  const wanted = new Set(items.filter(item => item.sourceType === sourceType).map(item => item.id));
  if (!wanted.size) return items;
  const selected = keys.filter(key => wanted.has(key.publicId)).map(key => key.key);
  if (selected.length !== wanted.size) throw new Error(`DISCLOSURE_${sourceType === "RSS" ? "RSS" : "SEC"}_KEY_MISSING`);
  const full = await load(selected);
  const byId = new Map(full.map(item => [item.id, item]));
  return items.map(item => {
    if (item.sourceType !== sourceType) return item;
    const hydrated = byId.get(item.id);
    if (!hydrated) throw new Error(`DISCLOSURE_${sourceType === "RSS" ? "RSS" : "SEC"}_ROW_MISSING`);
    return hydrated;
  });
}

export async function hydrateDisclosureRssPage<T extends PageItem>(
  items: T[], keys: RssKey[], load: (ids: number[]) => Promise<T[]>,
): Promise<T[]> {
  return hydratePage(items, "RSS", keys.map(key => ({ publicId: `${key.source}:${key.externalId}`, key: key.id })), load);
}

export async function hydrateDisclosureSecPage<T extends PageItem>(
  items: T[], accessions: string[], load: (accessions: string[]) => Promise<T[]>,
): Promise<T[]> {
  return hydratePage(items, "SEC_EDGAR", accessions.map(key => ({ publicId: `SEC:${key}`, key })), load);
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
