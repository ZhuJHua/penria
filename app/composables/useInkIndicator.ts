import { type MaybeRefOrGetter, onMounted, onUnmounted, type Ref, toValue, watch } from "vue";
import { placeAt, springTo } from "~/utils/motion";
import { afterPageTransition } from "~/utils/page-transition";

interface InkRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function measureWithin(node: Element, group: HTMLElement): InkRect {
  if (node instanceof HTMLElement) {
    let x = node.offsetLeft;
    let y = node.offsetTop;
    let parent = node.offsetParent;
    while (parent instanceof HTMLElement && parent !== group) {
      x += parent.offsetLeft + parent.clientLeft - parent.scrollLeft;
      y += parent.offsetTop + parent.clientTop - parent.scrollTop;
      parent = parent.offsetParent;
    }
    if (parent === group) {
      return { x, y, w: node.offsetWidth, h: node.offsetHeight };
    }
  }
  const rect = node.getBoundingClientRect();
  const frame = group.getBoundingClientRect();
  return {
    x: rect.left - frame.left - group.clientLeft + group.scrollLeft,
    y: rect.top - frame.top - group.clientTop + group.scrollTop,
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
  mode: "underline" | "fill" | "rail" = "underline",
): void {
  let observer: ResizeObserver | null = null;
  const observed = new Set<Element>();
  let lastTransform = "";

  const sync = (animate: boolean) => {
    const group = groupRef.value;
    if (!group) return;

    const selected = group.querySelector(
      mode === "rail"
        ? "[aria-current]"
        : ':scope > [aria-current], :scope > [aria-pressed="true"], :scope > [data-state="on"], :scope > [data-state="active"]',
    );
    const nextObserved = new Set<Element>();
    for (const child of group.children) {
      if (!child.classList.contains("ink-track")) {
        nextObserved.add(child);
      }
    }
    if (selected) nextObserved.add(selected);
    for (const el of observed) {
      if (!nextObserved.has(el)) {
        observer?.unobserve(el);
        observed.delete(el);
      }
    }
    for (const el of nextObserved) {
      if (!observed.has(el)) {
        observer?.observe(el);
        observed.add(el);
      }
    }
    let mark = group.querySelector<HTMLElement>(":scope > .ink-track > .ink-marker");

    const rect = selected && measureWithin(selected, group);
    if (!rect?.w || !rect.h) {
      if (mark) mark.hidden = true;
      delete group.dataset.inkReady;
      return;
    }

    const target: InkRect =
      mode === "fill"
        ? rect
        : mode === "rail"
          ? { x: 0, y: rect.y, w: 1.5, h: rect.h }
          : { x: rect.x, y: rect.y + rect.h - 1, w: rect.w, h: 1 };

    const transform = toTransform(target);
    if (mark && !mark.hidden && lastTransform === transform) return;
    lastTransform = transform;
    if (!mark) {
      const track = document.createElement("span");
      track.className = "ink-track";
      track.setAttribute("aria-hidden", "true");
      mark = document.createElement("span");
      mark.className = "ink-marker";
      mark.setAttribute("aria-hidden", "true");
      mark.style.transform = transform;
      track.append(mark);
      group.append(track);
    } else if (animate) {
      springTo(mark, transform);
    } else {
      placeAt(mark, transform);
    }

    group.dataset.inkReady = "";
    mark.hidden = false;
  };

  const onResize = () => afterPageTransition(() => sync(false));

  watch(
    groupRef,
    (group, _, onCleanup) => {
      if (!group) return;
      observer = new ResizeObserver(onResize);
      observer.observe(group);
      onResize();
      window.addEventListener("resize", onResize);
      onCleanup(() => {
        window.removeEventListener("resize", onResize);
        observer?.disconnect();
        observed.clear();
        lastTransform = "";
      });
    },
    { immediate: true, flush: "post" },
  );

  watch(
    () => toValue(activeKey),
    () => afterPageTransition(() => sync(true)),
    { flush: "post" },
  );
  onMounted(() => void document.fonts?.ready.then(onResize));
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
    if (onResize) {
      window.removeEventListener("resize", onResize);
      document.documentElement.style.removeProperty("--header-height");
    }
  });
}
