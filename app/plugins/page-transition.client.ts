import { playContentEntrance } from "~/utils/content-entrance";
import { prefersReducedMotion } from "~/utils/format";
import type { MotionHandle } from "~/utils/motion";
import { beginPageTransition, endPageTransition } from "~/utils/page-transition";

const SAFETY_IDLE_MS = 650;

/** Ends by itself should the page or its animations never finish. */
function beginBoundedTransition(): number {
  const token = beginPageTransition();
  setTimeout(() => endPageTransition(token), SAFETY_IDLE_MS);
  return token;
}

export default defineNuxtPlugin({
  enforce: "pre",
  setup(nuxtApp) {
    const router = useRouter();
    let landingScrollTop = 0;
    let hasUAVisualTransition = false;
    let mounting: number | null = null;
    let running: MotionHandle | null = null;

    // Captured, to run ahead of the router's own listener.
    window.addEventListener(
      "popstate",
      (event) => {
        hasUAVisualTransition = event.hasUAVisualTransition;
      },
      { capture: true },
    );

    // The router restores this position a frame too late, so note it and land there in time.
    nuxtApp.hook("app:mounted", () => {
      const { scrollBehavior } = router.options;
      router.options.scrollBehavior = (to, from, savedPosition) => {
        landingScrollTop = savedPosition?.top ?? 0;
        return scrollBehavior?.(to, from, savedPosition) ?? false;
      };
    });

    // Runs once the navigation is certain, but before the new page renders.
    router.afterEach((to, from, failure) => {
      const animatedByBrowser = hasUAVisualTransition;
      hasUAVisualTransition = false;
      if (failure) return;

      running?.cancel();
      running = null;
      if (mounting !== null) endPageTransition(mounting);
      mounting = null;

      if (
        to.path !== from.path &&
        to.meta.layout === "public" &&
        from.meta.layout === "public" &&
        !to.hash &&
        !animatedByBrowser &&
        !prefersReducedMotion()
      ) {
        mounting = beginBoundedTransition();
      }
    });

    nuxtApp.hook("page:finish", () => {
      if (mounting === null) return;
      mounting = null;

      // Scroll before picking the visible blocks, and before the first paint.
      window.scrollTo({ top: landingScrollTop, left: 0, behavior: "instant" });

      // Mounting may have used up most of the first allowance, so the animation gets its own.
      const token = beginBoundedTransition();
      running = playContentEntrance();
      void running.finished.then(() => endPageTransition(token));
    });
  },
});
