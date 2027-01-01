import { prefersReducedMotion, snappyTiming } from "@penria/ui";

const INK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const INK_EXIT = "cubic-bezier(0.4, 0, 1, 1)";

interface MotionTiming {
  duration: number;
  easing: string;
}

/** A damped spring (mass 1, stiffness 320, damping 34) as a CSS easing. */
const PAGE_SPRING_EASING =
  "linear(0, 0.0157, 0.0558, 0.1117, 0.1772, 0.2473, 0.3187, 0.3888, 0.4559, 0.519, 0.5773, 0.6307, 0.6789, 0.7222, 0.7607, 0.7947, 0.8246, 0.8507, 0.8734, 0.893, 0.9099, 0.9244, 0.9367, 0.9473, 0.9562, 0.9637, 0.9701, 0.9754, 0.9799, 0.9836, 0.9867, 0.9892, 0.9913, 0.9931, 0.9945, 0.9956, 0.9966, 0.9973, 0.9979, 0.9984, 1)";

function pageTiming(): MotionTiming {
  return CSS.supports("transition-timing-function", "linear(0, 1)")
    ? { duration: 420, easing: PAGE_SPRING_EASING }
    : { duration: 300, easing: INK_EASE };
}

export interface MotionHandle {
  finished: Promise<void>;
  cancel: () => void;
}

/** Holds every last frame until all animations are done, then releases them. */
function group(animations: Animation[]): MotionHandle {
  const cancel = () => {
    for (const anim of animations) anim.cancel();
  };
  // Cancelling rejects `finished`, which ends the group early.
  const finished = Promise.all(animations.map((anim) => anim.finished)).then(cancel, cancel);
  return { finished, cancel };
}

/** Fades targets in while they rise into place. */
export function animateEntrance(
  targets: Element[],
  options: { staggerMs?: number; duration?: number; offsetY?: number } = {},
): MotionHandle {
  if (prefersReducedMotion()) return group([]);

  const { staggerMs = 0, duration = 230, offsetY = 8 } = options;
  return group(
    targets.map((el, index) =>
      el.animate(
        {
          opacity: [0, 1],
          transform: [`translate3d(0, ${offsetY}px, 0)`, "translate3d(0, 0, 0)"],
        },
        { duration, delay: index * staggerMs, easing: INK_EASE, fill: "both" },
      ),
    ),
  );
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Maps an element resting at `rest` onto `target`, scaling uniformly around its center. */
export function boxTransform(rest: Box, target: Box): string {
  const dx = target.left + target.width / 2 - (rest.left + rest.width / 2);
  const dy = target.top + target.height / 2 - (rest.top + rest.height / 2);
  return `translate3d(${dx}px, ${dy}px, 0) scale(${target.width / rest.width})`;
}

/** Zooms lightbox media between its place on the page and the stage. */
export function animateZoom(
  el: HTMLElement | SVGElement,
  transform: [from: string, to: string],
  direction: "in" | "out",
  fade: boolean,
): MotionHandle {
  if (prefersReducedMotion()) return group([]);

  const timing = direction === "in" ? pageTiming() : { duration: 240, easing: INK_EASE };
  const animations = [el.animate({ transform }, { ...timing, fill: "both" })];
  if (fade) {
    animations.push(
      el.animate(
        { opacity: direction === "in" ? [0, 1] : [1, 0] },
        { duration: 180, easing: "ease-out", fill: "both" },
      ),
    );
  }
  return group(animations);
}

/** Shows an ink rule beside a heading, long enough to outlast the scroll. */
export function flashJumpMark(heading: HTMLElement): Animation {
  const keyframes = prefersReducedMotion()
    ? { opacity: [1, 1] }
    : { opacity: [1, 1, 0], offset: [0, 0.65, 1] };
  return heading.animate(keyframes, { duration: 2000, pseudoElement: "::before" });
}

export function animateLikePop(heartEl: HTMLElement) {
  if (prefersReducedMotion()) return;

  // The bounce lives in the values: an overshooting ease would race through them.
  heartEl.animate(
    { transform: ["scale(1)", "scale(0.82)", "scale(1.18)", "scale(1)"] },
    { duration: 420, easing: "ease-out" },
  );
}

function roll(
  el: Element,
  keyframes: PropertyIndexedKeyframes,
  timing: MotionTiming,
  done: () => void,
) {
  const animations = prefersReducedMotion()
    ? []
    : [el.animate(keyframes, { ...timing, fill: "both" })];
  void group(animations).finished.then(done);
}

export function animateRollEnter(el: Element, direction: number, done: () => void) {
  const from = `translate3d(0, ${direction * 80}%, 0)`;
  roll(el, { opacity: [0, 1], transform: [from, "translate3d(0, 0, 0)"] }, snappyTiming(), done);
}

export function animateRollLeave(el: Element, direction: number, done: () => void) {
  const to = `translate3d(0, ${direction * -80}%, 0)`;
  roll(
    el,
    { opacity: [1, 0], transform: ["translate3d(0, 0, 0)", to] },
    { duration: 180, easing: INK_EXIT },
    done,
  );
}
