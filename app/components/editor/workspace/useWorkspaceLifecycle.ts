import { onBeforeUnmount, onMounted } from "vue";
import { type LeaveConfirmControls, useLeaveConfirm } from "~/composables/useLeaveConfirm";

export interface UseWorkspaceLifecycleOptions {
  getCurrentPostId: () => string | undefined;
  shouldBlockNavigation: () => boolean;
  hasPendingSaveTimer: () => boolean;
  onSaveShortcut: () => void;
  onResize: () => void;
  onScroll?: () => void;
  onLinkIntercept: (href: string) => void;
  onUnmount: () => void;
}

export function useWorkspaceLifecycle(options: UseWorkspaceLifecycleOptions): LeaveConfirmControls {
  const leaveConfirm = useLeaveConfirm({ isDirty: options.shouldBlockNavigation });

  onBeforeRouteUpdate((to, from) =>
    to.params.id === from.params.id ||
    to.params.id === options.getCurrentPostId() ||
    !options.shouldBlockNavigation()
      ? true
      : leaveConfirm.requestConfirm(),
  );

  function onGlobalKeyDown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      options.onSaveShortcut();
    }
  }

  function onVisibilityChange() {
    if (document.hidden && options.hasPendingSaveTimer()) {
      options.onSaveShortcut();
    }
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (options.shouldBlockNavigation()) event.preventDefault();
  }

  function onDocumentClick(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      !options.shouldBlockNavigation()
    ) {
      return;
    }
    const link =
      event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (
      !link ||
      link.target === "_blank" ||
      link.hasAttribute("download") ||
      link.getAttribute("href")?.startsWith("#") ||
      link.isContentEditable
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    options.onLinkIntercept(link.href);
  }

  onMounted(() => {
    options.onResize();
    document.fonts?.ready.then(options.onResize);
    window.addEventListener("resize", options.onResize);
    if (options.onScroll) window.addEventListener("scroll", options.onScroll, { passive: true });
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocumentClick, { capture: true });
    document.addEventListener("keydown", onGlobalKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
  });

  onBeforeUnmount(() => {
    window.removeEventListener("resize", options.onResize);
    if (options.onScroll) window.removeEventListener("scroll", options.onScroll);
    window.removeEventListener("beforeunload", onBeforeUnload);
    document.removeEventListener("click", onDocumentClick, { capture: true });
    document.removeEventListener("keydown", onGlobalKeyDown);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    options.onUnmount();
  });

  return leaveConfirm;
}
