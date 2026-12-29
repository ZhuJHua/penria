import { onBeforeUnmount, onMounted, type Ref, watch } from "vue";
import { animateDrawerClose, animateDrawerOpen, stopDrawerAnimation } from "~/utils/motion";

/** Drives a modal menu that slides in from the edge and leaves on navigation or a wide viewport. */
export function useMenuDrawer(
  dialogRef: Ref<HTMLDialogElement | null>,
  onClosed: () => void,
  closesOnDesktop: () => boolean = () => true,
) {
  const route = useRoute();
  let pendingAfterClose: (() => void) | null = null;
  let desktopQuery: MediaQueryList | null = null;

  function onDialogClose() {
    if (dialogRef.value) stopDrawerAnimation(dialogRef.value);
    onClosed();
  }

  function finishClose() {
    dialogRef.value?.close();
    onDialogClose();
    const next = pendingAfterClose;
    pendingAfterClose = null;
    next?.();
  }

  function requestClose(afterClose?: () => void) {
    if (afterClose) pendingAfterClose = afterClose;
    if (dialogRef.value?.open) animateDrawerClose(dialogRef.value, finishClose);
    else finishClose();
  }

  function openDrawer() {
    pendingAfterClose = null;
    if (dialogRef.value) animateDrawerOpen(dialogRef.value);
  }

  function onBackdropClick(event: MouseEvent) {
    const dialog = dialogRef.value;
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const outside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (outside) requestClose();
  }

  function onDesktopBreakpoint(event: MediaQueryListEvent) {
    if (event.matches && closesOnDesktop() && dialogRef.value?.open) finishClose();
  }

  watch(
    () => route.fullPath,
    () => {
      if (dialogRef.value?.open) finishClose();
    },
  );

  onMounted(() => {
    desktopQuery = window.matchMedia("(min-width: 1024px)");
    desktopQuery.addEventListener("change", onDesktopBreakpoint);
  });

  onBeforeUnmount(() => {
    if (dialogRef.value) stopDrawerAnimation(dialogRef.value);
    desktopQuery?.removeEventListener("change", onDesktopBreakpoint);
  });

  return { openDrawer, requestClose, onDialogClose, onBackdropClick };
}
