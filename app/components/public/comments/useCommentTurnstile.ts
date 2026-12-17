import { onBeforeUnmount, onMounted, ref, watch } from "vue";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

const getTurnstile = (): TurnstileApi | undefined =>
  (window as Window & { turnstile?: TurnstileApi }).turnstile;

let turnstileLoadPromise: Promise<void> | null = null;

function readDocumentTheme(): "light" | "dark" {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
    ? "dark"
    : "light";
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  if (getTurnstile()) return Promise.resolve();
  if (turnstileLoadPromise) return turnstileLoadPromise;

  turnstileLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => {
          existing.remove();
          turnstileLoadPromise = null;
          reject(new Error("Turnstile script failed"));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      turnstileLoadPromise = null;
      reject(new Error("Turnstile script failed"));
    };
    document.head.appendChild(script);
  });

  return turnstileLoadPromise;
}

export function useCommentTurnstile(options: {
  allowComments: () => boolean;
  siteKey: () => string | null;
}) {
  const containerRef = ref<HTMLDivElement | null>(null);
  const token = ref<string | null>(null);
  const error = ref(false);
  const expired = ref(false);
  const attempt = ref(0);
  const theme = ref<"light" | "dark">(readDocumentTheme());

  let widgetId: string | null = null;
  let cleanup: (() => void) | undefined;
  let themeObserver: MutationObserver | null = null;

  function removeWidget() {
    const api = getTurnstile();
    if (widgetId && api) {
      try {
        api.remove(widgetId);
      } catch {}
      widgetId = null;
    }
  }

  function reset() {
    token.value = null;
    expired.value = false;
    const api = getTurnstile();
    if (widgetId && api) {
      try {
        api.reset(widgetId);
      } catch {}
    }
  }

  function retry() {
    expired.value = false;
    attempt.value++;
  }

  onMounted(() => {
    theme.value = readDocumentTheme();
    themeObserver = new MutationObserver(() => {
      const next = readDocumentTheme();
      if (next !== theme.value) theme.value = next;
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  });

  watch(
    [options.allowComments, options.siteKey, attempt, containerRef, theme],
    ([allow, siteKey, _attempt, container, currentTheme]) => {
      cleanup?.();
      cleanup = undefined;

      if (!import.meta.client || !allow || !siteKey || !container) return;

      let cancelled = false;
      token.value = null;
      error.value = false;
      expired.value = false;

      void loadTurnstileScript()
        .then(() => {
          const api = getTurnstile();
          if (cancelled || !containerRef.value || !api) return;
          removeWidget();
          widgetId = api.render(containerRef.value, {
            sitekey: siteKey,
            theme: currentTheme,
            callback: (nextToken) => {
              if (!cancelled) {
                token.value = nextToken;
                error.value = false;
                expired.value = false;
              }
            },
            "expired-callback": () => {
              if (!cancelled) {
                token.value = null;
                expired.value = true;
              }
            },
            "error-callback": () => {
              if (!cancelled) {
                token.value = null;
                expired.value = false;
                error.value = true;
              }
            },
          });
        })
        .catch(() => {
          if (!cancelled) error.value = true;
        });

      cleanup = () => {
        cancelled = true;
        removeWidget();
      };
    },
  );

  onBeforeUnmount(() => {
    themeObserver?.disconnect();
    cleanup?.();
  });

  return {
    containerRef,
    token,
    error,
    expired,
    retry,
    reset,
  };
}
