import { onBeforeUnmount, ref, watch } from "vue";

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
  const attempt = ref(0);

  let widgetId: string | null = null;
  let cleanup: (() => void) | undefined;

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
    const api = getTurnstile();
    if (widgetId && api) {
      try {
        api.reset(widgetId);
      } catch {}
    }
  }

  function retry() {
    attempt.value++;
  }

  watch(
    [options.allowComments, options.siteKey, attempt, containerRef],
    ([allow, siteKey, _attempt, container]) => {
      cleanup?.();
      cleanup = undefined;

      if (!import.meta.client || !allow || !siteKey || !container) return;

      let cancelled = false;
      error.value = false;

      void loadTurnstileScript()
        .then(() => {
          const api = getTurnstile();
          if (cancelled || !containerRef.value || !api) return;
          removeWidget();
          widgetId = api.render(containerRef.value, {
            sitekey: siteKey,
            theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
            callback: (nextToken) => {
              if (!cancelled) {
                token.value = nextToken;
                error.value = false;
              }
            },
            "expired-callback": () => {
              if (!cancelled) token.value = null;
            },
            "error-callback": () => {
              if (!cancelled) {
                token.value = null;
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
    cleanup?.();
  });

  return {
    containerRef,
    token,
    error,
    retry,
    reset,
  };
}
