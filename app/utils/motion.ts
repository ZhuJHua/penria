import { prefersReducedMotion } from "~/utils/format";

const INK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const INK_EXIT = "cubic-bezier(0.4, 0, 1, 1)";

type MotionPresetName = "page" | "snappy";

interface MotionTiming {
  duration: number;
  easing: string;
}

/**
 * Damped springs (mass 1) sampled into CSS easings, cut off once visually settled:
 * `page` has stiffness 320 and damping 34, `snappy` stiffness 480 and damping 38.
 */
const SPRINGS: Record<MotionPresetName, MotionTiming & { fallbackDuration: number }> = {
  page: {
    duration: 420,
    fallbackDuration: 300,
    easing:
      "linear(0, 0.0157, 0.0558, 0.1117, 0.1772, 0.2473, 0.3187, 0.3888, 0.4559, 0.519, 0.5773, 0.6307, 0.6789, 0.7222, 0.7607, 0.7947, 0.8246, 0.8507, 0.8734, 0.893, 0.9099, 0.9244, 0.9367, 0.9473, 0.9562, 0.9637, 0.9701, 0.9754, 0.9799, 0.9836, 0.9867, 0.9892, 0.9913, 0.9931, 0.9945, 0.9956, 0.9966, 0.9973, 0.9979, 0.9984, 1)",
  },
  snappy: {
    duration: 320,
    fallbackDuration: 200,
    easing:
      "linear(0, 0.0139, 0.0502, 0.1021, 0.1641, 0.2319, 0.3022, 0.3726, 0.4411, 0.5064, 0.5676, 0.6242, 0.6759, 0.7226, 0.7644, 0.8014, 0.834, 0.8625, 0.8871, 0.9082, 0.9263, 0.9415, 0.9543, 0.965, 0.9737, 0.9809, 0.9867, 0.9913, 0.995, 0.9978, 1, 1.0015, 1.0027, 1.0034, 1.0039, 1.0041, 1.0042, 1.0041, 1.004, 1.0038, 1)",
  },
};

export function supportsWaapi(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
}

function canAnimate(): boolean {
  return supportsWaapi() && !prefersReducedMotion();
}

function getMotionPreset(name: MotionPresetName): MotionTiming {
  const { duration, easing, fallbackDuration } = SPRINGS[name];
  return CSS.supports("transition-timing-function", "linear(0, 1)")
    ? { duration, easing }
    : { duration: fallbackDuration, easing: INK_EASE };
}

export interface MotionHandle {
  finished: Promise<void>;
  cancel: () => void;
}

const IDLE: MotionHandle = { finished: Promise.resolve(), cancel: () => {} };

/** Groups animations that hold their last frame until all are done, then lets go of them. */
function group(animations: Animation[]): MotionHandle {
  const cancel = () => {
    for (const anim of animations) anim.cancel();
  };
  // Cancelling rejects `finished`, which ends the group early.
  const finished = Promise.all(animations.map((anim) => anim.finished)).then(cancel, cancel);
  return { finished, cancel };
}

/** Soft GPU rise-and-fade for page content, paginated lists, and newly revealed blocks. */
export function animateEntrance(
  targets: HTMLElement[],
  options: { staggerMs?: number; duration?: number; offsetY?: number } = {},
): MotionHandle {
  if (targets.length === 0 || !canAnimate()) return IDLE;

  const { staggerMs = 0, duration = 240, offsetY = 8 } = options;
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

export interface Box {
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
  if (!canAnimate()) return IDLE;

  const timing = direction === "in" ? getMotionPreset("page") : { duration: 240, easing: INK_EASE };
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

/** Glides that a later one may take over mid-flight. */
const gliding = new WeakMap<HTMLElement, Animation>();

function stop(el: HTMLElement) {
  gliding.get(el)?.cancel();
  gliding.delete(el);
}

function currentTransform(el: HTMLElement): string {
  return gliding.has(el) ? getComputedStyle(el).transform : el.style.transform || "none";
}

function glide(
  el: HTMLElement,
  transform: [from: string, to: string],
  timing: MotionTiming,
  onDone?: () => void,
) {
  const anim = el.animate({ transform }, { ...timing, fill: "both" });
  gliding.set(el, anim);
  anim.onfinish = () => {
    stop(el);
    onDone?.();
  };
}

/** Puts an element at `transform` at once, dropping any glide still moving it. */
export function placeAt(el: HTMLElement, transform: string) {
  stop(el);
  el.style.transform = transform;
}

/** Springs an element from wherever it is to `transform`. */
export function springTo(el: HTMLElement, transform: string) {
  const from = currentTransform(el);
  placeAt(el, transform);
  if (canAnimate()) glide(el, [from, transform], getMotionPreset("snappy"));
}

/** Shows an ink rule beside a heading the reader jumped to, long enough to outlast the scroll. */
export function flashJumpMark(heading: HTMLElement): Animation | null {
  if (!supportsWaapi()) return null;
  // Under reduced motion the rule is simply there, then gone.
  const keyframes = prefersReducedMotion()
    ? { opacity: [1, 1] }
    : { opacity: [1, 1, 0], offset: [0, 0.65, 1] };
  return heading.animate(keyframes, { duration: 2000, pseudoElement: "::before" });
}

/** Tactile heart pop for article likes. */
export function animateLikePop(heartEl: HTMLElement) {
  if (!canAnimate()) return;

  // An overshooting ease would race through these keyframes, so the bounce lives in the values.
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
  if (canAnimate()) {
    void group([el.animate(keyframes, { ...timing, fill: "both" })]).finished.then(done);
  } else {
    done();
  }
}

/** Vertical spring roll for changing numeric counters (likes). */
export function animateRollEnter(el: Element, direction: number, done: () => void) {
  const from = `translate3d(0, ${direction * 80}%, 0)`;
  roll(
    el,
    { opacity: [0, 1], transform: [from, "translate3d(0, 0, 0)"] },
    getMotionPreset("snappy"),
    done,
  );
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

/** Slides a native top-layer <dialog> drawer open with the unified page spring. */
export function animateDrawerOpen(dialog: HTMLDialogElement) {
  const from = gliding.has(dialog) ? currentTransform(dialog) : "translate3d(100%, 0, 0)";
  stop(dialog);
  if (!dialog.open) dialog.showModal();
  dialog.dataset.visible = "";
  if (canAnimate()) glide(dialog, [from, "translate3d(0, 0, 0)"], getMotionPreset("page"));
}

/** Slides a drawer closed from wherever it is, then invokes `onClosed` to close the modal. */
export function animateDrawerClose(dialog: HTMLDialogElement, onClosed: () => void) {
  const closing = dialog.dataset.visible === undefined && gliding.has(dialog);
  if (closing) return;

  const from = currentTransform(dialog);
  stop(dialog);
  delete dialog.dataset.visible;
  if (canAnimate()) {
    // In pixels, because a percentage cannot be blended from a mid-flight matrix on the GPU.
    const to = `translate3d(${dialog.offsetWidth}px, 0, 0)`;
    glide(dialog, [from, to], { duration: 180, easing: INK_EXIT }, onClosed);
  } else {
    onClosed();
  }
}

export function stopDrawerAnimation(dialog: HTMLDialogElement) {
  stop(dialog);
  delete dialog.dataset.visible;
}
