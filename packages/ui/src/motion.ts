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
