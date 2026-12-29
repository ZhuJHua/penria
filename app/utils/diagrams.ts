import type { Locale } from "#shared/i18n";

export interface DiagramEnhanceOptions {
  getLocale?: () => Locale;
}

const MERMAID_SELECTOR = 'figure[data-code-block][data-language="mermaid"]';

export function enhanceDiagrams(root: HTMLElement, options?: DiagramEnhanceOptions) {
  if (import.meta.server) return;
  const figures = [...root.querySelectorAll<HTMLElement>(MERMAID_SELECTOR)];
  if (figures.length === 0) return;

  let cancelled = false;
  let started = false;
  let dispose: (() => void) | undefined;
  let observer: IntersectionObserver | undefined;

  function loadAndMount() {
    if (started || cancelled) return;
    started = true;
    observer?.disconnect();
    observer = undefined;
    void import("~/lib/mermaid")
      .then(({ mountDiagrams }) => {
        if (!cancelled) dispose = mountDiagrams(root, options);
      })
      .catch(() => {
        for (const figure of figures) {
          figure.dataset.diagramError = "true";
        }
      });
  }

  if (typeof IntersectionObserver === "function") {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadAndMount();
        }
      },
      { rootMargin: "320px 0px" },
    );
    for (const figure of figures) observer.observe(figure);
  } else {
    loadAndMount();
  }

  return () => {
    cancelled = true;
    observer?.disconnect();
    dispose?.();
  };
}
