import { describe, expect, it } from "vitest";
import { runBoundedProducerConsumer } from "./bounded-producer-consumer";

describe("bounded producer consumer", () => {
  it("overlaps bounded stages while respecting the queue cap and processing every item", async () => {
    const consumed: number[] = [];
    const result = await runBoundedProducerConsumer({
      items: Array.from({ length: 12 }, (_, index) => index),
      producerConcurrency: 3,
      consumerConcurrency: 2,
      queueCapacity: 2,
      produce: async (item) => { await new Promise((resolve) => setTimeout(resolve, item % 2)); return item; },
      consume: async (item) => { await new Promise((resolve) => setTimeout(resolve, 2)); consumed.push(item); },
    });

    expect([...consumed].sort((left, right) => left - right)).toEqual(Array.from({ length: 12 }, (_, index) => index));
    expect(result.maxProducerInFlight).toBeLessThanOrEqual(3);
    expect(result.maxConsumerInFlight).toBeLessThanOrEqual(2);
    expect(result.maxQueueDepth).toBeLessThanOrEqual(2);
    expect(result.maxProducerInFlight).toBeGreaterThan(1);
    expect(result.maxConsumerInFlight).toBeGreaterThan(1);
  });

  it("continues after a producer returns null and drains all successful results", async () => {
    const consumed: number[] = [];
    await runBoundedProducerConsumer({
      items: [0, 1, 2, 3], producerConcurrency: 2, consumerConcurrency: 2, queueCapacity: 1,
      produce: async (item) => item === 1 ? null : item,
      consume: async (item) => { consumed.push(item); },
    });
    expect([...consumed].sort((left, right) => left - right)).toEqual([0, 2, 3]);
  });

  it("rejects a failed producer without leaving consumers waiting", async () => {
    await expect(runBoundedProducerConsumer({
      items: [0, 1, 2], producerConcurrency: 2, consumerConcurrency: 2, queueCapacity: 1,
      produce: async (item) => { if (item === 1) throw new Error("producer failed"); return item; },
      consume: async () => { await new Promise((resolve) => setTimeout(resolve, 1)); },
    })).rejects.toThrow("producer failed");
  });

  it("rejects a failed consumer and releases producers waiting for queue space", async () => {
    await expect(runBoundedProducerConsumer({
      items: [0, 1, 2, 3], producerConcurrency: 4, consumerConcurrency: 1, queueCapacity: 1,
      produce: async (item) => item,
      consume: async () => { throw new Error("consumer failed"); },
    })).rejects.toThrow("consumer failed");
  });
});
