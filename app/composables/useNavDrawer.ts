import { onBeforeUnmount, onMounted, watch } from "vue";

interface UseNavDrawerOptions {
  open: () => boolean;
  close: () => void;
  routePath: () => string;
  closeOnDesktop?: () => boolean;
  desktopMediaQuery?: string;
}

export function useNavDrawer(options: UseNavDrawerOptions) {
  let pendingAfterClose: (() => void) | null = null;
  let desktopQuery: MediaQueryList | null = null;

  function flushPendingAfterClose() {
    const next = pendingAfterClose;
    pendingAfterClose = null;
    next?.();
  }

  function requestClose(afterClose?: () => void) {
    if (afterClose) pendingAfterClose = afterClose;
    if (options.open()) {
      options.close();
    } else {
      flushPendingAfterClose();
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

  /** Runs the follow-up as focus returns to the trigger, so a dialog it opens can return it there. */
  return { requestClose, onCloseAutoFocus: flushPendingAfterClose };
}
