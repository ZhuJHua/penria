import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { tv } from "./tv";

export interface DialogFeedback {
  tone: "error" | "info" | "success";
  message: string;
}

export type FocusReturnTarget = HTMLElement | null | (() => HTMLElement | null);

export const dialogStyles = tv({
  slots: {
    overlay: [
      "fixed inset-0 z-(--z-dialog) bg-scrim backdrop-blur-[1px]",
      "data-[state=open]:animate-backdrop-in data-[state=closed]:animate-backdrop-out",
      "motion-reduce:animate-none",
    ],
    content: [
      "fixed z-(--z-dialog) flex flex-col overflow-hidden bg-paper text-ink border-hairline shadow-popover outline-none",
      "motion-reduce:animate-none",
    ],
    header: "flex flex-none items-center justify-between gap-2",
    title:
      "min-w-0 [overflow-wrap:anywhere] font-serif text-[26px] leading-[1.4] font-reading-semibold text-ink",
    close: "shrink-0",
    body: "min-w-0 min-h-0 flex-1 overflow-y-auto overscroll-contain",
  },
  variants: {
    variant: {
      dialog: {
        content: [
          "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          "w-[min(560px,calc(100%-24px))] max-h-[min(86dvh,720px)] border rounded-panel",
          "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
        ],
        header: "pt-5 px-4 md:px-6 pb-2",
        body: "pt-1 px-4 md:px-6 pb-6",
      },
      search: {
        content: [
          "inset-x-0 top-[max(16px,env(safe-area-inset-top))] mx-auto min-w-0",
          "w-[min(560px,calc(100%-24px))] sm:w-[min(560px,calc(100%-40px))]",
          "max-h-[calc(100dvh-32px-env(safe-area-inset-top)-env(safe-area-inset-bottom))]",
          "sm:top-[min(12dvh,96px)] sm:max-h-[min(82dvh,640px)]",
          "border rounded-panel px-4 py-4 sm:px-6 sm:pt-5 sm:pb-6",
          "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
        ],
        header: "mb-3",
        title: "text-[22px] leading-[1.3] sm:text-[26px] sm:leading-[1.4]",
        body: "mt-3 list-none p-0 empty:hidden",
      },
      drawer: {
        content: [
          "inset-y-0 end-0 ms-auto h-dvh max-h-dvh w-[min(440px,88vw)]",
          "border-0 border-s rounded-none",
          "data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out",
          "rtl:data-[state=open]:animate-drawer-in-rtl rtl:data-[state=closed]:animate-drawer-out-rtl",
        ],
        header: "pt-5 px-4 md:px-6 pb-2 pe-[max(24px,env(safe-area-inset-right))]",
        body: "pt-1 px-4 md:px-6 pe-[max(24px,env(safe-area-inset-right))] pb-[calc(24px+env(safe-area-inset-bottom))]",
      },
      navDrawer: {
        content: [
          "inset-y-0 end-0 h-dvh max-h-dvh w-[min(360px,86vw)]",
          "border-0 border-s rounded-none",
          "ps-6 pe-[max(24px,env(safe-area-inset-right))]",
          "pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))]",
          "data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out",
          "rtl:data-[state=open]:animate-drawer-in-rtl rtl:data-[state=closed]:animate-drawer-out-rtl",
        ],
        header: "mb-4 gap-4",
      },
    },
    size: {
      default: {},
      wide: {},
    },
  },
  compoundVariants: [
    {
      variant: "dialog",
      size: "default",
      class: {
        content: "sm:w-[min(560px,calc(100%-40px))]",
      },
    },
    {
      variant: "dialog",
      size: "wide",
      class: {
        content: "sm:w-[min(920px,calc(100%-40px))]",
      },
    },
  ],
  defaultVariants: {
    variant: "dialog",
    size: "default",
  },
});

/**
 * Reka's DismissableLayer only disables outside-pointer dismissal on lower layers when a higher
 * layer sets `disableOutsidePointerEvents`. Non-modal layers (ActionMenu, Popover) opened inside
 * a modal Dialog leave the Dialog's pointer-events enabled, so clicking the backdrop would dismiss
 * both layers at once without this check.
 */
export function hasHigherDismissableLayer(content: HTMLElement | null): boolean {
  if (!content || typeof document === "undefined") return false;
  const layers = [...document.querySelectorAll<HTMLElement>("[data-dismissable-layer]")];
  const selfIndex = layers.indexOf(content);
  return (
    selfIndex !== -1 && layers.slice(selfIndex + 1).some((el) => el.dataset.state !== "closed")
  );
}

function resolveMenuTrigger(el: HTMLElement): HTMLElement | null {
  const menu = el.closest<HTMLElement>('[role="menu"][aria-labelledby]');
  const triggerId = menu?.getAttribute("aria-labelledby");
  if (!triggerId) return null;
  const trigger = document.getElementById(triggerId);
  return trigger instanceof HTMLElement ? trigger : null;
}

export function useDialogReturnFocus(
  open: () => boolean,
  returnFocusTo?: () => FocusReturnTarget | undefined,
) {
  const triggerEl = ref<HTMLElement | null>(null);
  const fallbackTriggerEl = ref<HTMLElement | null>(null);

  watch(
    open,
    (isOpen) => {
      if (isOpen && typeof document !== "undefined") {
        const active =
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== document.body &&
          document.activeElement !== document.documentElement
            ? document.activeElement
            : null;
        triggerEl.value = active;
        fallbackTriggerEl.value = active ? resolveMenuTrigger(active) : null;
      }
    },
    { immediate: true, flush: "sync" },
  );

  function handleCloseAutoFocus(event: Event) {
    const rawCustom = returnFocusTo?.();
    const customTarget = typeof rawCustom === "function" ? rawCustom() : rawCustom;
    const prev = triggerEl.value;
    const fallback = fallbackTriggerEl.value;
    triggerEl.value = null;
    fallbackTriggerEl.value = null;

    const target = [customTarget, prev, fallback].find((el) => el?.isConnected);
    if (target) {
      event.preventDefault();
      target.focus({ preventScroll: true });
    }
  }

  return { handleCloseAutoFocus };
}

export interface UseNavDrawerOptions {
  open: () => boolean;
  close: () => void;
  routePath: () => string;
  closeOnDesktop?: () => boolean;
  desktopMediaQuery?: string;
}

export function useNavDrawer(options: UseNavDrawerOptions) {
  let pendingAfterClose: (() => void) | null = null;
  let desktopQuery: MediaQueryList | null = null;

  function flushPendingAfterClose(): boolean {
    const next = pendingAfterClose;
    pendingAfterClose = null;
    if (!next) return false;
    next();
    return true;
  }

  function requestClose(afterClose?: () => void) {
    if (afterClose) pendingAfterClose = afterClose;
    if (options.open()) {
      options.close();
    } else {
      flushPendingAfterClose();
    }
  }

  function onCloseAutoFocus(event: Event) {
    if (flushPendingAfterClose()) {
      event.preventDefault();
    }
  }

  function onDesktopBreakpoint(event: MediaQueryListEvent) {
    if (event.matches && options.open() && (options.closeOnDesktop?.() ?? true)) {
      options.close();
    }
  }

  watch(options.routePath, () => {
    if (options.open()) {
      options.close();
    }
  });

  onMounted(() => {
    desktopQuery = window.matchMedia(options.desktopMediaQuery ?? "(min-width: 1024px)");
    desktopQuery.addEventListener("change", onDesktopBreakpoint);
  });

  onBeforeUnmount(() => {
    pendingAfterClose = null;
    desktopQuery?.removeEventListener("change", onDesktopBreakpoint);
  });

  return { requestClose, onCloseAutoFocus };
}
