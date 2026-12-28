import { prefersReducedMotion } from "~/utils/format";
import { morphingPostSlug, resolveMorphingPostSlug } from "~/utils/post-morph";
import {
  createPublicPreloader,
  type PublicPreloadTarget,
  resolvePublicPreloadTarget,
} from "~/utils/public-preload";

/** Safety cap while a view transition waits for rendering; normal navigations already have data ready. */
const MAX_FROZEN_MS = 400;
/** Upper bound on waiting for preloaded route data before handing off to the page component. */
const MAX_PRELOAD_WAIT_MS = 3000;

/** Whether the post title is inside the viewport once the page is scrolled to `scrollTop`. */
function isPostTitleVisible(slug: string, scrollTop: number): boolean {
  const title = document.querySelector(
    `.penria-post-title, #main a[href="/posts/${encodeURIComponent(slug)}"]`,
  );
  if (!title) return false;
  const { top, bottom } = title.getBoundingClientRect();
  const offset = window.scrollY - scrollTop;
  return bottom + offset > 0 && top + offset < window.innerHeight;
}

function warmDestinationAssets(target: PublicPreloadTarget, data: unknown): Promise<void> | void {
  if (!data || typeof data !== "object") return;
  const record = data as { hasMath?: unknown; kind?: unknown };
  const tasks: Promise<unknown>[] = [];
  if (record.hasMath === true) {
    tasks.push(import("~/components/public/KatexStyles.vue").catch(() => {}));
  }
  if (target.key.startsWith("public-post-") && record.kind === "locked") {
    tasks.push(import("~/components/public/UnlockCard.vue").catch(() => {}));
  }
  if (tasks.length === 0) return;
  return Promise.all(tasks).then(() => {});
}

export default defineNuxtPlugin({
  // Runs before Nuxt's own beforeResolve (view-transitions) and page:finish hooks.
  enforce: "pre",
  setup(nuxtApp) {
    const router = useRouter();
    const preloader = createPublicPreloader({
      fetcher: (url, query) => $fetch(url, query ? { query } : undefined),
      hasPayload: (key) => nuxtApp.payload.data[key] !== undefined,
      setPayload: (key, value) => {
        nuxtApp.payload.data[key] = value;
      },
      deletePayload: (key) => {
        delete nuxtApp.payload.data[key];
      },
      onPayloadReady: warmDestinationAssets,
    });

    preloader.markVisited(resolvePublicPreloadTarget(router.currentRoute.value)?.key ?? null);

    let navSeq = 0;
    let pendingPreload: Promise<void> | undefined;
    let cancelPendingWait: (() => void) | undefined;

    const supportsViewTransition = Boolean(document.startViewTransition);
    let skipTimer: ReturnType<typeof setTimeout> | undefined;
    let active: ViewTransition | undefined;

    // The router keeps its saved scroll positions private, so track them per history entry.
    const scrollTops = new Map<number, number>();
    const historyPosition = (): number => window.history.state?.position ?? 0;
    let position = historyPosition();
    let landingScrollTop = 0;

    router.beforeEach((to, from) => {
      navSeq++;
      cancelPendingWait?.();
      cancelPendingWait = undefined;
      pendingPreload = undefined;

      if (supportsViewTransition) {
        // Only back/forward has already moved the history entry by now; other navigations land at the top.
        const targetPos = historyPosition();
        landingScrollTop = targetPos === position ? 0 : (scrollTops.get(targetPos) ?? 0);
        scrollTops.set(position, window.scrollY);
        active = undefined;
      }

      const nextTarget = resolvePublicPreloadTarget(to);
      const prevTarget = resolvePublicPreloadTarget(from);
      if (nextTarget && nextTarget.key !== prevTarget?.key) {
        // Starts in parallel with Vue Router loading the route's JS/CSS chunks.
        pendingPreload = preloader.preloadForNavigation(nextTarget);
      }
    });

    router.beforeResolve(async (to, from) => {
      const seq = navSeq;
      const wait = pendingPreload;
      pendingPreload = undefined;

      if (wait) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let resolveCancel!: () => void;
        const cancelled = new Promise<void>((res) => {
          resolveCancel = res;
        });
        cancelPendingWait = resolveCancel;
        const capped = new Promise<void>((res) => {
          timer = setTimeout(res, MAX_PRELOAD_WAIT_MS);
        });
        try {
          await Promise.race([wait, cancelled, capped]);
        } finally {
          clearTimeout(timer);
          if (cancelPendingWait === resolveCancel) cancelPendingWait = undefined;
        }
        if (seq !== navSeq) return;
      }

      if (!supportsViewTransition) return;

      const slug = prefersReducedMotion() ? null : resolveMorphingPostSlug(to, from);
      const nextMorph = slug && isPostTitleVisible(slug, window.scrollY) ? slug : null;
      if (morphingPostSlug.value !== nextMorph) {
        morphingPostSlug.value = nextMorph;
        await nextTick();
      }
    });

    router.afterEach((to) => {
      position = historyPosition();
      preloader.markVisited(resolvePublicPreloadTarget(to)?.key ?? null);
      // Nuxt starts view transitions in beforeResolve; if none began (e.g. UA swipe-back or cancelled nav), release now.
      if (!active) morphingPostSlug.value = null;
    });

    if (supportsViewTransition) {
      nuxtApp.hook("page:view-transition:start", (transition) => {
        clearTimeout(skipTimer);
        skipTimer = setTimeout(() => transition.skipTransition(), MAX_FROZEN_MS);
        active = transition;
        void transition.finished
          .catch(() => {})
          .finally(() => {
            if (active === transition) {
              active = undefined;
              morphingPostSlug.value = null;
            }
          });
      });

      nuxtApp.hook("page:finish", async () => {
        clearTimeout(skipTimer);
        const slug = morphingPostSlug.value;
        // Scroll is restored only after the capture, so judge visibility from where it will land.
        if (slug && !isPostTitleVisible(slug, landingScrollTop)) {
          morphingPostSlug.value = null;
          await nextTick();
        }
      });
    }

    return {
      provide: {
        publicPreloader: preloader,
      },
    };
  },
});
