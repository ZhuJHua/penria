import { MemoryCache } from "./memory";

export function createRateLimiter() {
  const buckets = new Map<string, MemoryCache<number[]>>();
  return (
    namespace: string,
    key: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now(),
  ): { allowed: boolean; retryAfterSeconds: number } => {
    let bucket = buckets.get(namespace);
    if (!bucket) {
      bucket = new MemoryCache(4096);
      buckets.set(namespace, bucket);
    }
    const timestamps = (bucket.get(key) ?? []).filter((ts) => ts > nowMs - windowMs);
    if (timestamps.length >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((timestamps[0]! + windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    timestamps.push(nowMs);
    bucket.set(key, timestamps, windowMs);
    return { allowed: true, retryAfterSeconds: 0 };
  };
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;
