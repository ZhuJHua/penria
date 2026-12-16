import {
  type MaybeRefOrGetter,
  nextTick,
  onMounted,
  onUnmounted,
  type Ref,
  toValue,
  watch,
} from "vue";

interface InkRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function measureWithin(node: Element, group: HTMLElement): InkRect {
  const rect = node.getBoundingClientRect();
  const frame = group.getBoundingClientRect();
  return {
    x: rect.left - frame.left - group.clientLeft,
    y: rect.top - frame.top - group.clientTop,
    w: rect.width,
    h: rect.height,
  };
}

function toTransform({ x, y, w, h }: InkRect): string {
  return `translate3d(${x}px, ${y}px, 0) scale(${w}, ${h})`;
}

export function useInkIndicator(
  groupRef: Ref<HTMLElement | null>,
  activeKey: MaybeRefOrGetter<string | number | boolean | null | undefined>,
  mode: "underline" | "fill" = "underline",
): void {
  let observer: ResizeObserver | null = null;
  let cancelled = false;

  const sync = (animate: boolean) => {
    const group = groupRef.value;
    if (!group) return;

    const selected = group.querySelector(':scope > [aria-current], :scope > [aria-pressed="true"]');
    let mark = group.querySelector<HTMLElement>(":scope > .ink-track > .ink-marker");

    if (!selected) {
      if (mark) mark.hidden = true;
      delete group.dataset.inkReady;
      return;
    }

    const rect = measureWithin(selected, group);
    if (!rect.w || !rect.h) {
      if (mark) mark.hidden = true;
      delete group.dataset.inkReady;
      return;
    }

    const target: InkRect =
      mode === "fill" ? rect : { x: rect.x, y: rect.y + rect.h - 1, w: rect.w, h: 1 };

    if (!mark) {
      const track = document.createElement("span");
      track.className = "ink-track";
      track.setAttribute("aria-hidden", "true");
      mark = document.createElement("span");
      mark.className = "ink-marker";
      mark.setAttribute("aria-hidden", "true");
      track.append(mark);
      group.append(track);
      // First mount snaps immediately without sliding from (0,0).
      mark.style.transition = "none";
      mark.style.transform = toTransform(target);
      mark.getBoundingClientRect();
      mark.style.transition = "";
    } else if (!animate || prefersReducedMotion()) {
      mark.style.transition = "none";
      mark.style.transform = toTransform(target);
      mark.getBoundingClientRect();
      mark.style.transition = "";
    } else {
      const next = toTransform(target);
      if (mark.style.transform !== next) mark.style.transform = next;
    }

    group.dataset.inkReady = "";
    mark.hidden = false;
  };

  const onResize = () => sync(false);

  onMounted(() => {
    sync(false);
    window.addEventListener("resize", onResize);
    if (groupRef.value && typeof ResizeObserver === "function") {
      observer = new ResizeObserver(() => sync(false));
      observer.observe(groupRef.value);
    }
    void document.fonts?.ready.then(() => {
      if (!cancelled) sync(false);
    });
  });

  watch(
    () => toValue(activeKey),
    async () => {
      await nextTick();
      sync(true);
    },
  );

  onUnmounted(() => {
    cancelled = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", onResize);
    }
    observer?.disconnect();
  });
}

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
    if (onResize) window.removeEventListener("resize", onResize);
  });
}
