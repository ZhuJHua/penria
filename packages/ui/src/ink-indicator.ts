import { type MaybeRefOrGetter, onMounted, type Ref, toValue, watch } from "vue";
import { useUiConfig } from "./config";

const INK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** A damped spring (mass 1, stiffness 480, damping 38) as a CSS easing. */
const SNAPPY_SPRING_EASING =
  "linear(0, 0.0139, 0.0502, 0.1021, 0.1641, 0.2319, 0.3022, 0.3726, 0.4411, 0.5064, 0.5676, 0.6242, 0.6759, 0.7226, 0.7644, 0.8014, 0.834, 0.8625, 0.8871, 0.9082, 0.9263, 0.9415, 0.9543, 0.965, 0.9737, 0.9809, 0.9867, 0.9913, 0.995, 0.9978, 1, 1.0015, 1.0027, 1.0034, 1.0039, 1.0041, 1.0042, 1.0041, 1.004, 1.0038, 1)";

const gliding = new WeakMap<HTMLElement, Animation>();

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function stopGlide(el: HTMLElement) {
  gliding.get(el)?.cancel();
  gliding.delete(el);
}

function currentTransform(el: HTMLElement): string {
  return gliding.has(el) ? getComputedStyle(el).transform : el.style.transform || "none";
}

/** Timing for small elements that follow an action. */
export function snappyTiming(): { duration: number; easing: string } {
  return typeof CSS !== "undefined" && CSS.supports("transition-timing-function", "linear(0, 1)")
    ? { duration: 320, easing: SNAPPY_SPRING_EASING }
    : { duration: 200, easing: INK_EASE };
}

export function placeAt(el: HTMLElement, transform: string) {
  stopGlide(el);
  el.style.transform = transform;
}

/** Springs an element from wherever it is to `transform`. */
export function springTo(el: HTMLElement, transform: string) {
  const from = currentTransform(el);
  placeAt(el, transform);
  if (prefersReducedMotion()) return;
  const anim = el.animate({ transform: [from, transform] }, { ...snappyTiming(), fill: "both" });
  gliding.set(el, anim);
  anim.onfinish = () => stopGlide(el);
}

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
  const { scheduleMeasure: schedule } = useUiConfig();
  let observer: ResizeObserver | null = null;
  const observed = new Set<Element>();
  let lastTransform = "";

  const sync = (animate: boolean) => {
    const group = groupRef.value;
    if (!group) return;

    const selected = group.querySelector(
      mode === "rail" ? "[aria-current]" : ':scope > [aria-current], :scope > [data-state="on"]',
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

  const onResize = () => schedule(() => sync(false));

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
    () => schedule(() => sync(true)),
    { flush: "post" },
  );
  onMounted(() => void document.fonts?.ready.then(onResize));
}
