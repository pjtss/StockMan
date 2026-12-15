import { describe, expect, it } from "vitest";
import { createMarketRssParseCache } from "./market-rss";

const xml = '<rss><channel><item><guid>1</guid><title>Revenue rises</title><description>Sales grew.</description></item></channel></rss>';

describe("market RSS parse cache", () => {
  it("isolates returned objects and refreshes fetch time on a hit", () => {
    const parse = createMarketRssParseCache(2, 10000, 100, () => 1000);
    const first = parse(xml, "TEST", "https://example.com");
    first.items[0].title = "changed";
    (first.items[0].raw as { title: string }).title = "changed";
    const second = parse(xml, "TEST", "https://example.com");
    expect(second.fetchedAt).toBe(new Date(1000).toISOString());
    expect(second.items[0].title).toBe("Revenue rises");
    expect((second.items[0].raw as { title: string }).title).toBe("Revenue rises");
    second.items[0].title = "changed again";
    expect(parse(xml, "TEST", "https://example.com").items[0].title).toBe("Revenue rises");
  });

  it("separates sources and URLs, invalidates changed text and expires entries", () => {
    let time = 1000;
    const parse = createMarketRssParseCache(1, 10000, 100, () => time);
    parse(xml, "A", "url");
    const changed = xml.replace("Revenue rises", "Revenue falls");
    expect(parse(changed, "A", "url").items[0].title).toBe("Revenue falls");
    expect(parse(xml, "B", "url").source).toBe("B");
    expect(parse(xml, "B", "other").url).toBe("other");
    time += 101;
    expect(parse(xml, "B", "other").fetchedAt).not.toBe(new Date(time).toISOString());
    expect(() => parse("<rss>", "B", "other")).toThrow();
    expect(parse(xml, "B", "other").items).toHaveLength(1);
  });

  it("handles oversized bodies without retaining them", () => {
    const parse = createMarketRssParseCache(1, 1, 100, () => 1000);
    parse(xml, "A", "url");
    expect(parse(xml, "A", "url").fetchedAt).not.toBe(new Date(1000).toISOString());
  });
});
