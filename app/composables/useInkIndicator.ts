import { type MaybeRefOrGetter, onMounted, onUnmounted, type Ref, toValue, watch } from "vue";
import { prefersReducedMotion } from "~/utils/format";
import { animateIndicator, cancelIndicator } from "~/utils/motion";
import { isPageTransitionActive, whenPageTransitionIdle } from "~/utils/post-morph";

interface InkRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function measureWithin(node: Element, group: HTMLElement): InkRect {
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
  let observed: Element | null = null;
  let lastTransform = "";

  const sync = (animate: boolean) => {
    const group = groupRef.value;
    if (!group) return;

    const selected = group.querySelector(
      mode === "rail"
        ? "[aria-current]"
        : ':scope > [aria-current], :scope > [aria-pressed="true"]',
    );
    if (selected !== observed) {
      if (observed) observer?.unobserve(observed);
      if (selected) observer?.observe(selected);
      observed = selected;
    }
    let mark = group.querySelector<HTMLElement>(":scope > .ink-track > .ink-marker");

    if (!selected) {
      if (mark) {
        cancelIndicator(mark);
        mark.hidden = true;
      }
      delete group.dataset.inkReady;
      return;
    }

    const rect = measureWithin(selected, group);
    if (!rect.w || !rect.h) {
      if (mark) {
        cancelIndicator(mark);
        mark.hidden = true;
      }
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
    } else if (animate && !prefersReducedMotion()) {
      animateIndicator(mark, transform);
    } else {
      cancelIndicator(mark);
      mark.style.transform = transform;
    }

    group.dataset.inkReady = "";
    mark.hidden = false;
  };

  let disposed = false;
  const onResize = () => {
    if (isPageTransitionActive()) {
      void whenPageTransitionIdle().then(() => {
        if (!disposed) sync(false);
      });
      return;
    }
    sync(false);
  };

  watch(
    groupRef,
    (group, _, onCleanup) => {
      if (!group) return;
      let active = true;
      const start = () => {
        if (!active || disposed) return;
        if (typeof ResizeObserver === "function") {
          observer = new ResizeObserver(onResize);
          observer.observe(group);
        }
        sync(false);
      };
      if (isPageTransitionActive()) {
        void whenPageTransitionIdle().then(start);
      } else {
        start();
      }
      window.addEventListener("resize", onResize);
      onCleanup(() => {
        active = false;
        window.removeEventListener("resize", onResize);
        observer?.disconnect();
        observer = null;
        observed = null;
      });
    },
    { immediate: true, flush: "post" },
  );

  watch(
    () => toValue(activeKey),
    () => {
      if (!isPageTransitionActive()) sync(true);
    },
    { flush: "post" },
  );
  onMounted(() => void document.fonts?.ready.then(onResize));
  onUnmounted(() => {
    disposed = true;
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
    if (onResize) {
      window.removeEventListener("resize", onResize);
      document.documentElement.style.removeProperty("--header-height");
    }
  });
}
