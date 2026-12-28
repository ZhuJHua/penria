import { nextTick } from "vue";
import { nextTheme, resolveTheme } from "#shared/lib/theme";
import { useSiteStore } from "~/stores/site";
import { prefersReducedMotion } from "~/utils/format";

const REVEAL_MS = 480;
const REVEAL_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

let activeReveal: ViewTransition | undefined;

/** Cycles the theme, spreading the new palette outward from the clicked control. */
export function useThemeCycle(): (event: MouseEvent) => void {
  const store = useSiteStore();

  return (event) => {
    const next = nextTheme(store.theme);
    const samePalette = resolveTheme(next, store.systemDark) === store.resolvedTheme;
    if (samePalette || !document.startViewTransition || prefersReducedMotion()) {
      store.setTheme(next);
      return;
    }

    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const root = document.documentElement;
    root.dataset.themeReveal = "";
    const reveal = document.startViewTransition(async () => {
      store.setTheme(next);
      await nextTick();
    });
    activeReveal = reveal;

    reveal.ready.then(
      () =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          {
            duration: REVEAL_MS,
            easing: REVEAL_EASING,
            pseudoElement: "::view-transition-new(root)",
          },
        ),
      () => {}, // Skipped by a newer transition; the theme itself is already applied.
    );
    void reveal.finished
      .catch(() => {})
      .finally(() => {
        if (activeReveal !== reveal) return;
        activeReveal = undefined;
        delete root.dataset.themeReveal;
      });
  };
}
