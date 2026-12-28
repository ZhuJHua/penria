import type { ForesightOptions, HitSlop } from "@foresightjs/vue";
import { PRELOAD_TTL_MS, resolvePublicPreloadTarget } from "~/utils/public-preload";

/**
 * Memoized `v-foresight` binding helper for public navigation links.
 * Preloads the target route's JS/CSS chunks and its bounded API payload in parallel.
 */
export function usePublicPrefetch() {
  const nuxtApp = useNuxtApp();
  const router = useRouter();
  const optionCache = new Map<string, ForesightOptions>();

  function prefetchPath(to: string) {
    if (import.meta.server) return;
    void preloadRouteComponents(to, router).catch(() => {});
    const target = resolvePublicPreloadTarget(router.resolve(to));
    if (target) {
      void nuxtApp.$publicPreloader?.prefetch(target);
    }
  }

  function prefetchLink(to: string, hitSlop?: HitSlop): ForesightOptions {
    const cacheKey = hitSlop === undefined ? to : `${to}\0${JSON.stringify(hitSlop)}`;
    const cached = optionCache.get(cacheKey);
    if (cached) return cached;

    const options: ForesightOptions = {
      callback: () => prefetchPath(to),
      reactivateAfter: PRELOAD_TTL_MS,
      ...(hitSlop !== undefined ? { hitSlop } : {}),
    };
    optionCache.set(cacheKey, options);
    return options;
  }

  return { prefetchLink, prefetchPath };
}
