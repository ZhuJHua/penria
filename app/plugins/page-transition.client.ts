import { prefersReducedMotion } from "~/utils/format";
import {
  animateEntrance,
  animateTitleFlip,
  type MotionHandle,
  supportsWaapi,
} from "~/utils/motion";
import {
  beginPageTransition,
  collectFadeCandidates,
  computeTitleFlip,
  endPageTransition,
  isRectVisible,
  isSingleLineBox,
  isSupersededNavigation,
  resolveMorphingPostSlug,
  type TitleMetrics,
} from "~/utils/post-morph";

const FADE_DURATION_MS = 230;
const FADE_DELAY_MS = 30;
const SAFETY_IDLE_MS = 650;

function findPostTitleElement(slug: string, path: string): HTMLElement | null {
  if (path.startsWith("/posts/")) {
    return document.querySelector<HTMLElement>("#main .penria-post-title");
  }
  for (const el of document.querySelectorAll<HTMLElement>("#main [data-post-title]")) {
    if (el.dataset.postTitle === slug) return el;
  }
  return null;
}

function findContentContainer(): HTMLElement | null {
  const containers = document.querySelectorAll<HTMLElement>("#main [data-public-content]");
  return containers.length > 0 ? containers[containers.length - 1]! : null;
}

function measureTitle(el: HTMLElement): TitleMetrics {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const fontSize = Number.parseFloat(style.fontSize) || 16;
  const lineHeight = Number.parseFloat(style.lineHeight);
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    fontSize,
    singleLine: isSingleLineBox(rect.height, lineHeight, fontSize),
  };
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
    const scrollTops = new Map<number, number>();
    const historyPosition = (): number => window.history.state?.position ?? 0;
    let position = historyPosition();
    let hasUAVisualTransition = false;
    let pending: PendingTransition | null = null;
    let activeCleanup: (() => void) | null = null;
    let safetyTimer: ReturnType<typeof setTimeout> | undefined;

    function clearActive() {
      clearTimeout(safetyTimer);
      safetyTimer = undefined;
      activeCleanup?.();
      activeCleanup = null;
    }

    function abortPending() {
      if (!pending) return;
      const { token } = pending;
      pending = null;
      clearTimeout(safetyTimer);
      safetyTimer = undefined;
      endPageTransition(token);
    }

    window.addEventListener("popstate", (event) => {
      hasUAVisualTransition = Boolean(
        (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition,
      );
      if (hasUAVisualTransition) {
        clearActive();
        abortPending();
      }
    });

    router.beforeResolve((to, from) => {
      if (isSupersededNavigation(to)) return;

      const target = historyPosition();
      const landingScrollTop = target === position ? 0 : (scrollTops.get(target) ?? 0);
      scrollTops.set(position, window.scrollY);

      clearActive();
      abortPending();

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
      let fromMetrics: TitleMetrics | null = null;
      if (slug) {
        const titleEl = findPostTitleElement(slug, from.path);
        if (titleEl) {
          const measured = measureTitle(titleEl);
          if (isRectVisible(measured, window.innerHeight)) {
            fromMetrics = measured;
          }
        }
      }

      const token = beginPageTransition();
      pending = {
        token,
        toPath: to.path,
        landingScrollTop,
        slug,
        from: fromMetrics,
      };
      safetyTimer = setTimeout(() => endPageTransition(token), SAFETY_IDLE_MS);
    });

    router.afterEach((_to, _from, failure) => {
      position = historyPosition();
      hasUAVisualTransition = false;
      if (failure) abortPending();
    });

    const onError = () => {
      clearActive();
      abortPending();
    };
    router.onError(onError);
    nuxtApp.hook("app:error", onError);
    nuxtApp.hook("vue:error", onError);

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

      const content = findContentContainer();
      if (!content) {
        endPageTransition(next.token);
        return;
      }

      const viewportHeight = window.innerHeight;
      const titleEl = next.slug && next.from ? findPostTitleElement(next.slug, next.toPath) : null;
      const toMetrics = titleEl ? measureTitle(titleEl) : null;
      const flip =
        next.from && toMetrics ? computeTitleFlip(next.from, toMetrics, viewportHeight) : null;

      // Batch all geometry reads before starting any animations to avoid layout thrashing.
      const candidates = collectFadeCandidates(content, flip ? titleEl : null);
      const visibleTargets = candidates.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > 0 && rect.top < viewportHeight;
      });

      const handles: MotionHandle[] = [];
      if (flip && titleEl) {
        handles.push(animateTitleFlip(titleEl, flip));
      }
      if (visibleTargets.length > 0) {
        handles.push(
          animateEntrance(visibleTargets, {
            duration: FADE_DURATION_MS,
            delay: flip ? FADE_DELAY_MS : 0,
          }),
        );
      }

      if (handles.length === 0) {
        endPageTransition(next.token);
        return;
      }

      let cleaned = false;
      const cleanup = (cancel: boolean) => {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(safetyTimer);
        safetyTimer = undefined;
        if (cancel) {
          for (const handle of handles) handle.cancel();
        }
        if (activeCleanup === cancelCleanup) activeCleanup = null;
        endPageTransition(next.token);
      };
      const cancelCleanup = () => cleanup(true);
      activeCleanup = cancelCleanup;

      void Promise.allSettled(handles.map((handle) => handle.finished)).then(() => {
        cleanup(false);
      });
    });
  },
});
