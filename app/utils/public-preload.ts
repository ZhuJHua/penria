export interface PublicRouteLike {
  name?: string | symbol | null;
  params: Record<string, unknown>;
  query: Record<string, unknown>;
}

export interface PublicPreloadTarget {
  key: string;
  url: string;
  query?: Record<string, string | number>;
}

export const PREFETCH_CONCURRENCY = 2;
export const PREFETCH_QUEUE_LIMIT = 4;
export const PRELOAD_CACHE_LIMIT = 24;
export const PRELOAD_TTL_MS = 2 * 60 * 1000;

function singleParam(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Maps a public Nuxt route to its exact `useAsyncData` payload key and API endpoint. */
export function resolvePublicPreloadTarget(route: PublicRouteLike): PublicPreloadTarget | null {
  switch (route.name) {
    case "index": {
      const raw = Number(route.query.page);
      const page = Number.isSafeInteger(raw) && raw > 1 ? raw : 1;
      return {
        key: `public-home-${page}`,
        url: "/api/public/home",
        ...(page > 1 ? { query: { page } } : {}),
      };
    }
    case "posts-slug": {
      const slug = singleParam(route.params.slug);
      const preview = singleParam(route.query.preview);
      if (!slug || preview) return null;
      return {
        key: `public-post-${slug}`,
        url: `/api/public/posts/${encodeURIComponent(slug)}`,
      };
    }
    case "archives":
      return { key: "public-archives", url: "/api/public/archives" };
    case "categories-slug": {
      const slug = singleParam(route.params.slug);
      if (!slug) return null;
      return {
        key: `public-category-${slug}`,
        url: `/api/public/categories/${encodeURIComponent(slug)}`,
      };
    }
    case "tags-slug": {
      const slug = singleParam(route.params.slug);
      if (!slug) return null;
      return {
        key: `public-tag-${slug}`,
        url: `/api/public/tags/${encodeURIComponent(slug)}`,
      };
    }
    case "moments": {
      const tag = singleParam(route.query.tag) || undefined;
      const page = singleParam(route.query.page) || undefined;
      const query: Record<string, string> = {};
      if (tag) query.tag = tag;
      if (page) query.page = page;
      return {
        key: `public-moments-${tag ?? ""}-${page ?? "1"}`,
        url: "/api/public/moments",
        ...(Object.keys(query).length > 0 ? { query } : {}),
      };
    }
    case "slug": {
      const slug = singleParam(route.params.slug);
      if (!slug || route.query.preview === "draft") return null;
      return {
        key: `public-page-${slug}`,
        url: `/api/public/pages/${encodeURIComponent(slug)}`,
      };
    }
    default:
      return null;
  }
}

export interface PublicPreloaderOptions {
  fetcher: (url: string, query?: Record<string, string | number>) => Promise<unknown>;
  hasPayload: (key: string) => boolean;
  setPayload: (key: string, value: unknown) => void;
  deletePayload: (key: string) => void;
  onPayloadReady?: (target: PublicPreloadTarget, data: unknown) => Promise<void> | void;
  maxConcurrent?: number;
  maxQueue?: number;
  maxCacheEntries?: number;
  ttlMs?: number;
  now?: () => number;
}

export interface PublicPreloader {
  prefetch: (target: PublicPreloadTarget) => Promise<void>;
  preloadForNavigation: (target: PublicPreloadTarget) => Promise<void>;
  markVisited: (key: string | null) => void;
  isFresh: (key: string) => boolean;
}

interface QueuedPrefetch {
  target: PublicPreloadTarget;
  promise: Promise<void>;
  resolve: () => void;
}

/**
 * Bounded, singleflight preloader for public Nuxt routes.
 * - Prefetch calls share a low concurrency cap and bounded FIFO queue (dropping oldest intent on overflow).
 * - Navigation preloads bypass the prefetch queue and deduplicate onto any matching in-flight prefetch.
 * - Cached payload entries are bounded by an LRU limit and freshness TTL.
 */
export function createPublicPreloader(options: PublicPreloaderOptions): PublicPreloader {
  const maxConcurrent = options.maxConcurrent ?? PREFETCH_CONCURRENCY;
  const maxQueue = options.maxQueue ?? PREFETCH_QUEUE_LIMIT;
  const maxCacheEntries = options.maxCacheEntries ?? PRELOAD_CACHE_LIMIT;
  const ttlMs = options.ttlMs ?? PRELOAD_TTL_MS;
  const now = options.now ?? Date.now;

  const inFlight = new Map<string, Promise<void>>();
  const queued: QueuedPrefetch[] = [];
  const cachedAt = new Map<string, number>();
  let activePrefetches = 0;
  let pinnedKey: string | null = null;

  function isFresh(key: string): boolean {
    if (!options.hasPayload(key)) {
      cachedAt.delete(key);
      return false;
    }
    const storedAt = cachedAt.get(key);
    return storedAt === undefined || now() - storedAt < ttlMs;
  }

  function touchCache(key: string) {
    cachedAt.delete(key);
    cachedAt.set(key, now());
  }

  function evictOverflow() {
    while (cachedAt.size > maxCacheEntries) {
      let evicted = false;
      for (const key of cachedAt.keys()) {
        if (key === pinnedKey || inFlight.has(key)) continue;
        cachedAt.delete(key);
        options.deletePayload(key);
        evicted = true;
        break;
      }
      if (!evicted) break;
    }
  }

  function drainQueue() {
    while (activePrefetches < maxConcurrent && queued.length > 0) {
      const next = queued.shift()!;
      if (isFresh(next.target.key) || inFlight.has(next.target.key)) {
        next.resolve();
        continue;
      }
      void startFetch(next.target, true).finally(next.resolve);
    }
  }

  function startFetch(target: PublicPreloadTarget, isPrefetch: boolean): Promise<void> {
    if (isPrefetch) activePrefetches++;
    let request: Promise<unknown>;
    try {
      request = Promise.resolve(options.fetcher(target.url, target.query));
    } catch (error) {
      request = Promise.reject(error);
    }
    const run = request
      .then(async (data) => {
        options.setPayload(target.key, data);
        touchCache(target.key);
        evictOverflow();
        await options.onPayloadReady?.(target, data);
      })
      .catch(() => {
        // Leave payload untouched on errors so the destination page runs its own error path.
      })
      .finally(() => {
        if (inFlight.get(target.key) === run) inFlight.delete(target.key);
        if (isPrefetch) {
          activePrefetches--;
          drainQueue();
        }
      });
    inFlight.set(target.key, run);
    return run;
  }

  function prefetch(target: PublicPreloadTarget): Promise<void> {
    if (isFresh(target.key)) return Promise.resolve();

    const running = inFlight.get(target.key);
    if (running) return running;

    const queuedIndex = queued.findIndex((item) => item.target.key === target.key);
    if (queuedIndex !== -1) {
      const [existing] = queued.splice(queuedIndex, 1);
      queued.push(existing!);
      return existing!.promise;
    }

    if (activePrefetches < maxConcurrent) {
      return startFetch(target, true);
    }

    let resolve!: () => void;
    const promise = new Promise<void>((res) => {
      resolve = res;
    });
    queued.push({ target, promise, resolve });
    while (queued.length > maxQueue) {
      queued.shift()?.resolve();
    }
    return promise;
  }

  function preloadForNavigation(target: PublicPreloadTarget): Promise<void> {
    pinnedKey = target.key;
    if (isFresh(target.key)) {
      touchCache(target.key);
      return Promise.resolve();
    }

    const running = inFlight.get(target.key);
    if (running) return running;

    const queuedIndex = queued.findIndex((item) => item.target.key === target.key);
    if (queuedIndex !== -1) {
      const [promoted] = queued.splice(queuedIndex, 1);
      const run = startFetch(target, false);
      void run.finally(() => promoted!.resolve());
      return run;
    }

    return startFetch(target, false);
  }

  function markVisited(key: string | null) {
    pinnedKey = key;
    if (key && options.hasPayload(key)) {
      if (!cachedAt.has(key)) touchCache(key);
      evictOverflow();
    }
  }

  return { prefetch, preloadForNavigation, markVisited, isFresh };
}
