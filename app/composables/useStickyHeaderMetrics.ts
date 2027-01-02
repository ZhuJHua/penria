import { onMounted, onUnmounted } from "vue";

export function useStickyHeaderMetrics(): void {
  let observer: ResizeObserver | null = null;

  onMounted(() => {
    const header = document.getElementById("site-header");
    if (!header) return;
    const update = () =>
      document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
    update();
    observer = new ResizeObserver(update);
    observer.observe(header);
  });

  onUnmounted(() => {
    observer?.disconnect();
    document.documentElement.style.removeProperty("--header-height");
  });
}
