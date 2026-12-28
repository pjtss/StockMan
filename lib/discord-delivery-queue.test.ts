import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), getPool: vi.fn() }));
vi.mock("@/lib/db", () => ({ getDb: mocks.getDb, getPool: mocks.getPool }));

import { discordDeliveryQueue, marketRssArticles } from "@/lib/schema";
import { markDiscordDeliverySending, markDiscordDeliverySuperseded, persistDiscordDeliveryOutcome } from "./discord-delivery-queue";

describe("markDiscordDeliverySending", () => {
  beforeEach(() => {
    mocks.getDb.mockReset();
    mocks.getPool.mockReset();
  });

  it("moves a claimed row to SENDING with a millisecond-precision lease using parameterized SQL", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 7 }] }) };
    mocks.getPool.mockReturnValue(client);
    const claimedAt = new Date("2026-12-28T13:16:25.909Z");

    const sendingAt = await markDiscordDeliverySending(7, claimedAt);

    expect(client.query).toHaveBeenCalledOnce();
    const [query, values] = client.query.mock.calls[0] as [string, unknown[]];
    expect(query).toContain("SET status = 'SENDING', updated_at = date_trunc('milliseconds', $1::timestamptz)");
    expect(query).toContain("WHERE id = $2 AND status = 'PROCESSING' AND updated_at = $3");
    expect(values).toEqual([sendingAt, 7, claimedAt]);
    expect(sendingAt).toBeInstanceOf(Date);
  });

  it("fails closed when the PROCESSING lease no longer matches", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rowCount: 0, rows: [] }) };
    mocks.getPool.mockReturnValue(client);

    await expect(markDiscordDeliverySending(7, new Date())).rejects.toThrow("discord_delivery_claim_lost_before_send");
  });
});

describe("persistDiscordDeliveryOutcome", () => {
  beforeEach(() => {
    mocks.getDb.mockReset();
    mocks.getPool.mockReset();
  });

  it("persists the queue outcome and optional RSS article state in one node-postgres transaction", async () => {
    const queries: Array<{ text: string; values?: unknown[] }> = [];
    const client = {
      query: vi.fn(async (text: string, values?: unknown[]) => {
        queries.push({ text, values });
        return { rowCount: text.startsWith("UPDATE discord_delivery_queue") ? 1 : 1, rows: [] };
      }),
      release: vi.fn(),
    };
    mocks.getPool.mockReturnValue({ connect: vi.fn().mockResolvedValue(client) });
    const claimedAt = new Date("2026-09-26T03:00:00.123Z");

    await persistDiscordDeliveryOutcome({ id: 7, articleId: 19, status: "PENDING", attempts: 2, claimedAt, expectedStatus: "SENDING", error: "Discord HTTP 503" });

    expect(queries.map((query) => query.text.trim().split(/\s+/).slice(0, 2).join(" "))).toEqual([
      "BEGIN", "UPDATE discord_delivery_queue", "UPDATE market_rss_articles", "COMMIT",
    ]);
    expect(queries[1].values).toMatchObject(["PENDING", 2, "Discord HTTP 503", expect.any(Date), expect.any(Date), 7, "SENDING", claimedAt]);
    expect(queries[2].values).toEqual([19, "PENDING", expect.any(Date), "Discord HTTP 503"]);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it("rolls back and preserves the lease-loss signal when no queue row matches", async () => {
    const client = {
      query: vi.fn(async (text: string) => ({ rowCount: text.startsWith("UPDATE discord_delivery_queue") ? 0 : null, rows: [] })),
      release: vi.fn(),
    };
    mocks.getPool.mockReturnValue({ connect: vi.fn().mockResolvedValue(client) });

    await expect(persistDiscordDeliveryOutcome({ id: 7, articleId: null, status: "SENT", attempts: 1, claimedAt: new Date(), expectedStatus: "SENDING" }))
      .rejects.toThrow("discord_delivery_claim_lost_before_outcome_persist");
    expect(client.query.mock.calls.map(([text]) => String(text).trim())).toEqual(["BEGIN", expect.stringContaining("UPDATE discord_delivery_queue"), "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledOnce();
  });
});

describe("markDiscordDeliverySuperseded", () => {
  beforeEach(() => { mocks.getDb.mockReset(); mocks.getPool.mockReset(); });

  it("atomically retires the stale queue row and reopens only a failed RSS article without incrementing attempts", async () => {
    const updates: Array<{ table: unknown; values: Record<string, unknown>; condition: unknown }> = [];
    const tx = {
      update(table: unknown) {
        return {
          set(values: Record<string, unknown>) {
            return {
              where(condition: unknown) {
                updates.push({ table, values, condition });
                const result = updates.length === 1 ? [{ id: 7 }] : [];
                return Object.assign(Promise.resolve(result), { returning: async () => result });
              },
            };
          },
        };
      },
    };
    mocks.getDb.mockReturnValue({ transaction: (callback: (transaction: typeof tx) => Promise<void>) => callback(tx) });
    const claimedAt = new Date("2026-09-26T03:00:00.123Z");

    await markDiscordDeliverySuperseded({ id: 7, articleId: 19, claimedAt });

    expect(updates).toHaveLength(2);
    expect(updates[0].table).toBe(discordDeliveryQueue);
    expect(updates[0].values).toMatchObject({ status: "FAILED", lastError: "market_rss_payload_superseded" });
    expect(new PgDialect().sqlToQuery(updates[0].condition as never).params).toEqual([7, "PROCESSING", claimedAt.toISOString()]);
    expect(updates[1].table).toBe(marketRssArticles);
    expect(updates[1].values).toMatchObject({ notificationStatus: "PENDING", lastError: null });
    expect(updates[1].values).not.toHaveProperty("notificationAttempts");
    expect(new PgDialect().sqlToQuery(updates[1].condition as never).params).toEqual([19, "FAILED"]);
  });

  it("does not reopen the article when the queue lease was already lost", async () => {
    let updateCount = 0;
    const tx = {
      update() {
        return {
          set() {
            return {
              where() {
                updateCount++;
                return Object.assign(Promise.resolve([]), { returning: async () => [] });
              },
            };
          },
        };
      },
    };
    mocks.getDb.mockReturnValue({ transaction: (callback: (transaction: typeof tx) => Promise<void>) => callback(tx) });

    await expect(markDiscordDeliverySuperseded({ id: 7, articleId: 19, claimedAt: new Date() }))
      .rejects.toThrow("discord_delivery_claim_lost_before_supersede");
    expect(updateCount).toBe(1);
  });
});
