import { captureTitle, findArticleTitle, playContentEntrance } from "~/utils/content-entrance";
import { prefersReducedMotion } from "~/utils/format";
import { type MotionHandle, supportsWaapi } from "~/utils/motion";
import {
  beginPageTransition,
  endPageTransition,
  isSupersededNavigation,
} from "~/utils/page-transition";
import { resolveMorphingPostSlug, type TitleMetrics } from "~/utils/post-morph";

const SAFETY_IDLE_MS = 650;

function findPostTitleElement(slug: string, path: string): HTMLElement | null {
  if (path.startsWith("/posts/")) return findArticleTitle();
  return document.querySelector<HTMLElement>(`#main [data-post-title="${CSS.escape(slug)}"]`);
}

/** Ends by itself should the page or its animations never finish. */
function beginBoundedTransition(): number {
  const token = beginPageTransition();
  setTimeout(() => endPageTransition(token), SAFETY_IDLE_MS);
  return token;
}

interface PendingTransition {
  token: number;
  toPath: string;
  slug: string | null;
  from: TitleMetrics | null;
}

export default defineNuxtPlugin({
  enforce: "pre",
  // Its guard must see whether navigation-data found the navigation superseded.
  dependsOn: ["navigation-data"],
  setup(nuxtApp) {
    if (!supportsWaapi()) return;

    const router = useRouter();
    let landingScrollTop = 0;
    let hasUAVisualTransition = false;
    let pending: PendingTransition | null = null;
    let running: MotionHandle | null = null;

    function abortPending() {
      if (pending) endPageTransition(pending.token);
      pending = null;
    }

    function abortTransition() {
      running?.cancel();
      running = null;
      abortPending();
    }

    window.addEventListener("popstate", (event) => {
      hasUAVisualTransition = Boolean(
        (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition,
      );
      if (hasUAVisualTransition) abortTransition();
    });

    // The router restores this position a frame too late, so note it and land there in time.
    nuxtApp.hook("app:mounted", () => {
      const { scrollBehavior } = router.options;
      router.options.scrollBehavior = (to, from, savedPosition) => {
        landingScrollTop = savedPosition?.top ?? 0;
        return scrollBehavior?.(to, from, savedPosition) ?? false;
      };
    });

    router.beforeResolve((to, from) => {
      if (isSupersededNavigation(to)) return;

      landingScrollTop = 0;
      abortTransition();

      if (
        from.matched.length === 0 ||
        to.path === from.path ||
        to.meta.layout !== "public" ||
        from.meta.layout !== "public" ||
        to.hash ||
        hasUAVisualTransition ||
        prefersReducedMotion()
      ) {
        return;
      }

      const slug = resolveMorphingPostSlug(to, from);
      pending = {
        token: beginBoundedTransition(),
        toPath: to.path,
        slug,
        from: slug ? captureTitle(findPostTitleElement(slug, from.path)) : null,
      };
    });

    router.afterEach((_to, _from, failure) => {
      hasUAVisualTransition = false;
      if (failure) abortPending();
    });

    router.onError(abortTransition);
    nuxtApp.hook("app:error", abortTransition);
    nuxtApp.hook("vue:error", abortTransition);

    nuxtApp.hook("page:finish", () => {
      const next = pending;
      pending = null;
      if (!next) return;

      if (router.currentRoute.value.path !== next.toPath) {
        endPageTransition(next.token);
        return;
      }

      // Align scroll before measuring and before first paint so FLIP targets exact viewport coordinates.
      if (window.scrollY !== landingScrollTop) {
        window.scrollTo({ top: landingScrollTop, left: 0, behavior: "instant" });
      }

      // Mounting may have used up most of the first allowance, so the animation gets its own.
      const token = beginBoundedTransition();
      running = playContentEntrance(
        next.from,
        next.slug ? findPostTitleElement(next.slug, next.toPath) : null,
      );
      if (running) void running.finished.then(() => endPageTransition(token));
      else endPageTransition(token);
    });
  },
});
