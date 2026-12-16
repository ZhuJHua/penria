import type { CacheProvider } from "./types";

export type PublicCacheNamespace = "settings" | "taxonomy" | "posts" | "moments";

const STARTUP_INVALIDATION_NAMESPACES: readonly PublicCacheNamespace[] = [
  "settings",
  "taxonomy",
  "posts",
  "moments",
];

export interface PublicReadCache {
  readonly enabled: boolean;
  getOrLoad<T>(
    namespace: PublicCacheNamespace,
    key: string,
    loader: () => Promise<T>,
    options?: { ttlMs?: number; resolveTtlMs?: (value: T) => number },
  ): Promise<T>;
  invalidate(...namespaces: PublicCacheNamespace[]): Promise<void>;
}

const DEFAULT_READ_CACHE_TTL_MS = 5 * 60 * 1000;

export const NOOP_PUBLIC_READ_CACHE: PublicReadCache = {
  enabled: false,
  getOrLoad: (_namespace, _key, loader) => loader(),
  invalidate: async () => {},
};

export function createRedisReadCache(
  cache: CacheProvider,
  defaultTtlMs = DEFAULT_READ_CACHE_TTL_MS,
): PublicReadCache {
  const pendingInvalidations = new Set<PublicCacheNamespace>(STARTUP_INVALIDATION_NAMESPACES);

  async function bumpVersion(namespace: PublicCacheNamespace) {
    try {
      const version = await cache.incr(`pub:ver:${namespace}`, 1);
      pendingInvalidations.delete(namespace);
      return version;
    } catch {
      pendingInvalidations.add(namespace);
      return null;
    }
  }

  async function readVersion(namespace: PublicCacheNamespace): Promise<number | null> {
    if (pendingInvalidations.has(namespace)) return bumpVersion(namespace);
    try {
      const value = await cache.get<number>(`pub:ver:${namespace}`);
      return typeof value === "number" && Number.isFinite(value) ? value : 0;
    } catch {
      return null;
    }
  }

  return {
    enabled: true,
    async getOrLoad<T>(
      namespace: PublicCacheNamespace,
      key: string,
      loader: () => Promise<T>,
      options?: { ttlMs?: number; resolveTtlMs?: (value: T) => number },
    ): Promise<T> {
      const version = await readVersion(namespace);
      if (version === null) {
        return loader();
      }
      const cacheKey = `pub:v${version}:${namespace}:${key}`;
      try {
        const cached = await cache.get<{ v: T }>(cacheKey);
        if (cached !== undefined) {
          return cached.v;
        }
      } catch {
        return loader();
      }

      const fresh = await loader();
      const ttlMs = options?.resolveTtlMs
        ? options.resolveTtlMs(fresh)
        : (options?.ttlMs ?? defaultTtlMs);
      if (ttlMs > 0) {
        try {
          await cache.set(cacheKey, { v: fresh }, ttlMs);
        } catch {
          // Cache write failures must never break public reads.
        }
      }
      return fresh;
    },
    async invalidate(...namespaces: PublicCacheNamespace[]): Promise<void> {
      await Promise.all([...new Set(namespaces)].map(bumpVersion));
    },
  };
}
