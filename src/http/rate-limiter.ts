/**
 * Fixed-capacity token bucket store for HTTP admission control.
 *
 * Each bucket refills continuously at `capacity / windowMs`, so a client may
 * burst up to the capacity and then sustain roughly one request per
 * `windowMs / capacity`. Continuous refill is chosen over a fixed window
 * because a fixed window lets a client spend a full allowance at the end of one
 * window and again at the start of the next.
 *
 * Keys are opaque strings assembled by the caller. The store never knows about
 * routes, cookies, or IP addresses, which keeps the limit arithmetic testable
 * with an injected clock and no timers.
 */

export interface TokenBucketLimit {
  /** Maximum tokens available after an idle period. */
  readonly capacity: number;
  /** Time in milliseconds for an empty bucket to refill to capacity. */
  readonly windowMs: number;
}

export type TokenBucketDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

interface BucketEntry {
  tokens: number;
  updatedAt: number;
  limit: TokenBucketLimit;
}

export interface TokenBucketStore {
  /** Consumes one token from `key`, or reports how long the caller must wait. */
  consume(key: string, limit: TokenBucketLimit): TokenBucketDecision;
  /** Drops fully refilled entries that are no longer enforcing anything. */
  sweep(): void;
  /** Current tracked bucket count; used by tests to prove idle cleanup. */
  size(): number;
}

/** Sweeping at most once a minute keeps the hot path allocation-light. */
const SWEEP_INTERVAL_MS = 60_000;

export interface TokenBucketStoreOptions {
  readonly now?: () => number;
}

export function createTokenBucketStore(
  options: TokenBucketStoreOptions = {},
): TokenBucketStore {
  const now = options.now ?? Date.now;
  const buckets = new Map<string, BucketEntry>();
  let lastSweepAt = now();

  function refill(entry: BucketEntry, at: number): void {
    const { capacity, windowMs } = entry.limit;
    if (entry.tokens >= capacity) {
      entry.tokens = capacity;
      entry.updatedAt = at;
      return;
    }

    const refillPerMs = capacity / windowMs;
    entry.tokens = Math.min(
      capacity,
      entry.tokens + (at - entry.updatedAt) * refillPerMs,
    );
    entry.updatedAt = at;
  }

  function dropFullBuckets(): void {
    for (const [key, entry] of buckets) {
      // A full bucket is indistinguishable from an absent one, so dropping it
      // frees memory without granting an extra request.
      if (entry.tokens >= entry.limit.capacity) {
        buckets.delete(key);
      }
    }
  }

  function sweepIfDue(at: number): void {
    if (at - lastSweepAt < SWEEP_INTERVAL_MS) {
      return;
    }
    lastSweepAt = at;

    for (const entry of buckets.values()) {
      refill(entry, at);
    }
    dropFullBuckets();
  }

  return {
    consume(key, limit) {
      const at = now();
      sweepIfDue(at);

      const existing = buckets.get(key);
      if (existing === undefined) {
        buckets.set(key, { tokens: limit.capacity - 1, updatedAt: at, limit });
        return { allowed: true };
      }

      refill(existing, at);

      if (existing.tokens >= 1) {
        existing.tokens -= 1;
        return { allowed: true };
      }

      const refillPerMs = limit.capacity / limit.windowMs;
      const waitMs = (1 - existing.tokens) / refillPerMs;

      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1_000)),
      };
    },

    sweep() {
      const at = now();
      lastSweepAt = at;
      for (const entry of buckets.values()) {
        refill(entry, at);
      }
      dropFullBuckets();
    },

    size() {
      return buckets.size;
    },
  };
}
