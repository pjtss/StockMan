import { createHash } from "node:crypto";

type Window = { startedAt: number; count: number };
const windows = new Map<string, Window>();
const MAX_WINDOWS = 4_096;
const POLICIES = {
  read: { perClient: 60, perClientWindowMs: 60_000, global: 1_200, globalWindowMs: 60_000 },
  write: { perClient: 20, perClientWindowMs: 10 * 60_000, global: 300, globalWindowMs: 10 * 60_000 },
} as const;

function take(key: string, limit: number, durationMs: number, now: number, cost: number) {
  const current = windows.get(key);
  if (!current || now - current.startedAt >= durationMs) { windows.set(key, { startedAt: now, count: cost }); return { allowed: true, retryAfterSeconds: 0 }; }
  if (current.count + cost > limit) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((durationMs - (now - current.startedAt)) / 1000)) };
  current.count += cost;
  return { allowed: true, retryAfterSeconds: 0 };
}

function prune(now: number) {
  if (windows.size < MAX_WINDOWS) return;
  for (const [key, entry] of windows) if (now - entry.startedAt >= 10 * 60_000) windows.delete(key);
  while (windows.size >= MAX_WINDOWS) { const oldest = windows.keys().next(); if (oldest.done) break; windows.delete(oldest.value); }
}

/** Single-process guard for public reads and writes; only a one-way IP key is retained in memory. */
export function consumePriceDetectionPublicLimit(kind: keyof typeof POLICIES, clientKey: string, now = Date.now(), cost = 1) {
  prune(now);
  const policy = POLICIES[kind];
  const keyHash = createHash("sha256").update(clientKey || "unknown").digest("hex");
  const units = Math.max(1, Math.min(policy.perClient, Math.trunc(cost) || 1));
  const client = take(`${kind}:client:${keyHash}`, policy.perClient, policy.perClientWindowMs, now, units);
  if (!client.allowed) return client;
  return take(`${kind}:global`, policy.global, policy.globalWindowMs, now, units);
}
