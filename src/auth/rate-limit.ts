/**
 * In-memory token bucket per key (plans/05: "rate-limit POST /authorize per IP; in-memory token
 * bucket is fine for v1"). Each server instance keeps its own buckets, so the real limit is
 * per instance. Good enough to slow down key-validation abuse.
 */
export interface RateLimiter {
  /** Takes one token for `key`. Returns false when the bucket is empty. */
  take(key: string): boolean;
  reset(): void;
}

export function createRateLimiter(opts: {
  capacity: number;
  refillPerSecond: number;
  maxKeys?: number;
  now?: () => number;
}): RateLimiter {
  const { capacity, refillPerSecond, maxKeys = 10_000, now = Date.now } = opts;
  const buckets = new Map<string, { tokens: number; at: number }>();
  return {
    take(key) {
      const t = now();
      const b = buckets.get(key) ?? { tokens: capacity, at: t };
      b.tokens = Math.min(capacity, b.tokens + ((t - b.at) / 1000) * refillPerSecond);
      b.at = t;
      buckets.delete(key); // re-insert so Map order tracks recency
      if (buckets.size >= maxKeys) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
      buckets.set(key, b);
      if (b.tokens < 1) return false;
      b.tokens -= 1;
      return true;
    },
    reset() {
      buckets.clear();
    },
  };
}

/** 10 sign-in attempts per IP, refilling one every 60 seconds. */
export const authorizeLimiter = createRateLimiter({ capacity: 10, refillPerSecond: 1 / 60 });
