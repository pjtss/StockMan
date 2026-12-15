import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { createMarketRssParseCache, parseMarketRss } from "../lib/market-rss";

const xml = "<rss><channel>" + Array.from({ length: 500 }, (_, i) =>
  `<item><guid>${i}</guid><title>Company ${i} announces results</title><description>Revenue increased 18% in the quarter. Guidance improved.</description><link>https://example.com/${i}</link></item>`
).join("") + "</channel></rss>";
const cached = createMarketRssParseCache();
const direct = parseMarketRss(xml, "BENCH", "https://example.com");
cached(xml, "BENCH", "https://example.com");
assert.deepEqual(cached(xml, "BENCH", "https://example.com").items, direct.items);
function measure(parse: typeof parseMarketRss) {
  const start = performance.now();
  let count = 0;
  for (let i = 0; i < 20; i++) count += parse(xml, "BENCH", "https://example.com").items.length;
  return { ms: Math.round(performance.now() - start), count };
}
console.log(JSON.stringify({ direct: measure(parseMarketRss), cached: measure(cached), iterations: 20, itemsPerFeed: 500 }));
