export type BoundedProducerConsumerOptions<TItem, TResult> = {
  items: readonly TItem[];
  producerConcurrency: number;
  consumerConcurrency: number;
  queueCapacity: number;
  produce: (item: TItem, index: number) => Promise<TResult | null>;
  consume: (result: TResult, index: number) => Promise<void>;
};

/** Runs bounded producer and consumer lanes with backpressure and no unbounded result buffering. */
export async function runBoundedProducerConsumer<TItem, TResult>({
  items, producerConcurrency, consumerConcurrency, queueCapacity, produce, consume,
}: BoundedProducerConsumerOptions<TItem, TResult>) {
  const producerLimit = Math.max(1, Math.min(Math.floor(producerConcurrency) || 1, items.length));
  const consumerLimit = Math.max(1, Math.min(Math.floor(consumerConcurrency) || 1, items.length));
  const capacity = Math.max(1, Math.floor(queueCapacity) || 1);
  const queue: Array<{ result: TResult; index: number }> = [];
  const producerWaiters = new Set<() => void>();
  const consumerWaiters = new Set<() => void>();
  let cursor = 0;
  let activeProducers = 0;
  let activeConsumers = 0;
  let completedProducers = 0;
  let firstError: unknown = null;
  let maxProducerInFlight = 0;
  let maxConsumerInFlight = 0;
  let maxQueueDepth = 0;
  const wake = (waiters: Set<() => void>) => {
    for (const resolve of waiters) resolve();
    waiters.clear();
  };
  const wait = (waiters: Set<() => void>) => new Promise<void>((resolve) => waiters.add(resolve));

  async function producer() {
    while (true) {
      if (firstError !== null) return;
      const index = cursor++;
      const item = items[index];
      if (item === undefined) return;
      activeProducers += 1;
      maxProducerInFlight = Math.max(maxProducerInFlight, activeProducers);
      let result: TResult | null;
      try { result = await produce(item, index); }
      catch (error) { firstError ??= error; result = null; }
      finally {
        activeProducers -= 1;
        completedProducers += 1;
        wake(producerWaiters);
        wake(consumerWaiters);
      }
      if (firstError !== null) return;
      if (result === null) continue;
      while (queue.length >= capacity && firstError === null) await wait(producerWaiters);
      if (firstError !== null) return;
      queue.push({ result, index });
      maxQueueDepth = Math.max(maxQueueDepth, queue.length);
      wake(consumerWaiters);
    }
  }

  async function consumer() {
    while ((completedProducers < items.length && firstError === null) || queue.length > 0) {
      if (queue.length === 0) { await wait(consumerWaiters); continue; }
      const entry = queue.shift()!;
      wake(producerWaiters);
      activeConsumers += 1;
      maxConsumerInFlight = Math.max(maxConsumerInFlight, activeConsumers);
      try { await consume(entry.result, entry.index); }
      catch (error) { firstError ??= error; wake(producerWaiters); wake(consumerWaiters); }
      finally { activeConsumers -= 1; }
    }
  }

  await Promise.all([
    ...Array.from({ length: producerLimit }, producer),
    ...Array.from({ length: consumerLimit }, consumer),
  ]);
  if (firstError !== null) throw firstError;
  return { maxProducerInFlight, maxConsumerInFlight, maxQueueDepth };
}
