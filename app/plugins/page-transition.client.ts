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

interface PendingTransition {
  token: number;
  toPath: string;
  landingScrollTop: number;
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
    // The router keeps its saved scroll positions private, so track them per history entry.
    // Pushing also leaves a copy in the entry itself, which outlives a reload.
    const scrollTops = new Map<number, number>();
    const historyPosition = (): number => window.history.state?.position ?? 0;
    let position = historyPosition();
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

    router.beforeResolve((to, from) => {
      if (isSupersededNavigation(to)) return;

      const target = historyPosition();
      let landingScrollTop = 0;
      if (target === position) {
        window.history.replaceState({ ...window.history.state, scrollTop: window.scrollY }, "");
      } else {
        landingScrollTop = scrollTops.get(target) ?? window.history.state?.scrollTop ?? 0;
      }
      scrollTops.set(position, window.scrollY);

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
      const token = beginPageTransition();
      pending = {
        token,
        toPath: to.path,
        landingScrollTop,
        slug,
        from: slug ? captureTitle(findPostTitleElement(slug, from.path)) : null,
      };
      setTimeout(() => endPageTransition(token), SAFETY_IDLE_MS);
    });

    router.afterEach((_to, _from, failure) => {
      position = historyPosition();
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
      if (window.scrollY !== next.landingScrollTop) {
        window.scrollTo({ top: next.landingScrollTop, left: 0, behavior: "instant" });
      }

      running = playContentEntrance(
        next.from,
        next.slug ? findPostTitleElement(next.slug, next.toPath) : null,
      );
      if (running) void running.finished.then(() => endPageTransition(next.token));
      else endPageTransition(next.token);
    });
  },
});
