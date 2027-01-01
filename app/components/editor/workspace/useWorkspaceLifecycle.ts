import { onBeforeUnmount, onMounted } from "vue";
import { type LeaveConfirmControls, useLeaveConfirm } from "~/composables/useLeaveConfirm";

export interface UseWorkspaceLifecycleOptions {
  getCurrentId: () => string | undefined;
  shouldBlockNavigation: () => boolean;
  /** Clears unsaved state so a confirmed full page load is not blocked again. */
  allowLeave: () => void;
  onSaveShortcut: () => void;
  onViewportChange: () => void;
  /** Autosave waiting for its delay. It runs when the tab is hidden. */
  hasPendingSaveTimer?: () => boolean;
}

export function useWorkspaceLifecycle(options: UseWorkspaceLifecycleOptions): LeaveConfirmControls {
  const leaveConfirm = useLeaveConfirm({ isDirty: options.shouldBlockNavigation });

  onBeforeRouteUpdate((to, from) =>
    to.params.id === from.params.id ||
    to.params.id === options.getCurrentId() ||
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
    if (document.hidden && options.hasPendingSaveTimer?.()) {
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
    void leaveConfirm.requestConfirm().then((allowed) => {
      if (!allowed) return;
      options.allowLeave();
      window.location.assign(link.href);
    });
  }

  onMounted(() => {
    options.onViewportChange();
    document.fonts?.ready.then(options.onViewportChange);
    window.addEventListener("resize", options.onViewportChange);
    window.addEventListener("scroll", options.onViewportChange, { passive: true });
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocumentClick, { capture: true });
    document.addEventListener("keydown", onGlobalKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
  });

  onBeforeUnmount(() => {
    window.removeEventListener("resize", options.onViewportChange);
    window.removeEventListener("scroll", options.onViewportChange);
    window.removeEventListener("beforeunload", onBeforeUnload);
    document.removeEventListener("click", onDocumentClick, { capture: true });
    document.removeEventListener("keydown", onGlobalKeyDown);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  return leaveConfirm;
}
