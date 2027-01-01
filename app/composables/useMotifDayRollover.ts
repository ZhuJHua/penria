import { onBeforeUnmount, onMounted } from "vue";
import { msUntilNextMotifDay } from "#shared/lib/motif";

/** Runs the callback when the motif calendar day changes, and when a tab that slept through it returns. */
export function useMotifDayRollover(onRollover: () => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(rollover, msUntilNextMotifDay());
  }

  function rollover() {
    onRollover();
    schedule();
  }

  function onVisibilityChange() {
    if (document.visibilityState === "visible") rollover();
  }

  onMounted(() => {
    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
  });

  onBeforeUnmount(() => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  });
}
