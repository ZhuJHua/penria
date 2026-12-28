import { prefersReducedMotion } from "~/utils/format";
import { morphingPostSlug, resolveMorphingPostSlug } from "~/utils/post-morph";

/** The browser freezes the page while a transition waits for data, so slow loads skip the animation. */
const MAX_FROZEN_MS = 400;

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

export default defineNuxtPlugin({
  // Runs before Nuxt's own page:finish hook, which lets the browser capture the new page.
  enforce: "pre",
  // Its guard must see whether navigation-data found the navigation superseded.
  dependsOn: ["navigation-data"],
  setup(nuxtApp) {
    if (!document.startViewTransition) return;

    let skipTimer: ReturnType<typeof setTimeout> | undefined;
    let active: ViewTransition | undefined;

    // The router keeps its saved scroll positions private, so track them per history entry.
    const scrollTops = new Map<number, number>();
    const historyPosition = (): number => window.history.state?.position ?? 0;
    let position = historyPosition();
    let landingScrollTop = 0;

    const router = useRouter();
    router.beforeResolve(async (to, from) => {
      // A superseded navigation must not disturb the one replacing it.
      if (to.meta.viewTransition === false) return;
      // Only back/forward has already moved the history entry by now; other navigations land at the top.
      const target = historyPosition();
      landingScrollTop = target === position ? 0 : (scrollTops.get(target) ?? 0);
      scrollTops.set(position, window.scrollY);

      active = undefined;
      const slug = prefersReducedMotion() ? null : resolveMorphingPostSlug(to, from);
      morphingPostSlug.value = slug && isPostTitleVisible(slug, window.scrollY) ? slug : null;
      await nextTick();
    });
    router.afterEach(() => {
      position = historyPosition();
      // Nuxt starts view transitions in beforeResolve; if none began (e.g. UA swipe-back or cancelled nav), release now.
      if (!active) morphingPostSlug.value = null;
    });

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
  },
});
