import { MemoryCacheProvider } from "./memory";
import type { CacheProvider } from "./types";

export function createRateLimiter(shared?: CacheProvider) {
  const buckets = new Map<string, CacheProvider>();
  return (namespace: string, key: string, limit: number, windowMs: number, nowMs?: number) => {
    let cache = shared ?? buckets.get(namespace);
    if (!cache) {
      cache = new MemoryCacheProvider(4096);
      buckets.set(namespace, cache);
    }
    return cache.slidingWindowRateLimit(`limit:${namespace}:${key}`, limit, windowMs, nowMs);
  };
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;
