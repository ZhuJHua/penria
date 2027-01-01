import { onMounted, onUnmounted } from "vue";

export function useStickyHeaderMetrics(): void {
  let observer: ResizeObserver | null = null;
  let onResize: (() => void) | null = null;

  onMounted(() => {
    const header = document.getElementById("site-header");
    if (!header) return;
    const update = () =>
      document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
    onResize = update;
    update();
    window.addEventListener("resize", update);
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(update);
      observer.observe(header);
    }
  });

  onUnmounted(() => {
    observer?.disconnect();
    if (onResize) {
      window.removeEventListener("resize", onResize);
      document.documentElement.style.removeProperty("--header-height");
    }
  });
}
