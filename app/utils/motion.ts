import { spring } from "animejs/easings/spring";
import { type WAAPIAnimation, waapi } from "animejs/waapi";
import { prefersReducedMotion } from "~/utils/format";

export const INK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const INK_EXIT = "cubic-bezier(0.4, 0, 1, 1)";

type MotionPresetName = "page" | "snappy";

interface MotionTiming {
  duration: number;
  ease: string;
}

const SPRING_SPECS: Record<
  MotionPresetName,
  {
    params: Parameters<typeof spring>[0];
    maxDuration: number;
    fallbackDuration: number;
  }
> = {
  page: {
    params: { stiffness: 320, damping: 34, mass: 1 },
    maxDuration: 420,
    fallbackDuration: 300,
  },
  snappy: {
    params: { stiffness: 480, damping: 38, mass: 1 },
    maxDuration: 320,
    fallbackDuration: 200,
  },
};

const presetCache = new Map<MotionPresetName, MotionTiming>();

export function supportsWaapi(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
}

function canAnimate(): boolean {
  return supportsWaapi() && !prefersReducedMotion();
}

function supportsLinearEasing(): boolean {
  if (!supportsWaapi()) return false;
  try {
    document.createElement("div").animate({ opacity: 0 }, { easing: "linear(0, 1)" }).cancel();
    return true;
  } catch {
    return false;
  }
}

export function getMotionPreset(name: MotionPresetName): MotionTiming {
  const cached = presetCache.get(name);
  if (cached) return cached;

  const spec = SPRING_SPECS[name];
  let timing: MotionTiming;
  if (supportsLinearEasing()) {
    const curve = spring(spec.params);
    const total = curve.settlingDuration;
    const duration = Math.min(Math.round(total), spec.maxDuration);
    const ratio = duration / total;
    timing = {
      duration,
      ease: waapi.convertEase((p) => (p >= 1 ? 1 : curve.ease(p * ratio)), 40),
    };
  } else {
    timing = { duration: spec.fallbackDuration, ease: INK_EASE };
  }

  presetCache.set(name, timing);
  return timing;
}

export interface MotionHandle {
  finished: Promise<void>;
  cancel: () => void;
}

const IDLE: MotionHandle = { finished: Promise.resolve(), cancel: () => {} };

/** Clears every inline style the animations left behind once they finish or are cancelled. */
function wrapRevertingAnimations(animations: WAAPIAnimation[]): MotionHandle {
  let resolve!: () => void;
  const finished = new Promise<void>((done) => {
    resolve = done;
  });
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    for (const anim of animations) anim.revert();
    resolve();
  };
  void Promise.all(animations).then(finish);
  return { finished, cancel: finish };
}

/** Soft GPU rise-and-fade for page content, paginated lists, and newly revealed blocks. */
export function animateEntrance(
  targets: HTMLElement[],
  options: { staggerMs?: number; duration?: number; offsetY?: number } = {},
): MotionHandle {
  if (targets.length === 0 || !canAnimate()) return IDLE;

  const { staggerMs = 0, duration = 240, offsetY = 8 } = options;
  return wrapRevertingAnimations([
    waapi.animate(targets, {
      opacity: [0, 1],
      transform: [`translate3d(0, ${offsetY}px, 0)`, "translate3d(0, 0, 0)"],
      duration,
      delay: (_: unknown, index: number) => index * staggerMs,
      ease: INK_EASE,
    }),
  ]);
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

  const { duration, ease } =
    direction === "in" ? getMotionPreset("page") : { duration: 240, ease: INK_EASE };
  const animations = [waapi.animate(el, { transform, duration, ease })];
  if (fade) {
    animations.push(
      waapi.animate(el, {
        opacity: direction === "in" ? [0, 1] : [1, 0],
        duration: 180,
        ease: "ease-out",
      }),
    );
  }
  return wrapRevertingAnimations(animations);
}

/** Animations that a later one may take over mid-flight. */
const retargetable = new WeakMap<HTMLElement, WAAPIAnimation>();

function track(el: HTMLElement, anim: WAAPIAnimation, onDone?: () => void) {
  retargetable.set(el, anim);
  void anim.then(() => {
    if (retargetable.get(el) !== anim) return;
    retargetable.delete(el);
    onDone?.();
  });
}

/** Stops a tracked animation where it is, so the next one can continue from there. */
function freeze(el: HTMLElement) {
  retargetable.get(el)?.cancel();
  retargetable.delete(el);
}

/** Puts an element at `transform` at once, dropping any spring still moving it. */
export function placeAt(el: HTMLElement, transform: string) {
  freeze(el);
  el.style.transform = transform;
}

/** Springs an element from wherever it is to `transform`. */
export function springTo(el: HTMLElement, transform: string) {
  if (canAnimate()) track(el, waapi.animate(el, { transform, ...getMotionPreset("snappy") }));
  else placeAt(el, transform);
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
  wrapRevertingAnimations([
    waapi.animate(heartEl, {
      transform: ["scale(1)", "scale(0.82)", "scale(1.18)", "scale(1)"],
      duration: 420,
      ease: "ease-out",
    }),
  ]);
}

/** Vertical spring roll for changing numeric counters (likes). */
export function animateRollEnter(el: Element, direction: number, done: () => void) {
  if (!canAnimate()) {
    done();
    return;
  }
  const anim = waapi.animate(el as HTMLElement, {
    opacity: [0, 1],
    transform: [`translate3d(0, ${direction * 80}%, 0)`, "translate3d(0, 0, 0)"],
    ...getMotionPreset("snappy"),
  });
  void wrapRevertingAnimations([anim]).finished.then(done);
}

export function animateRollLeave(el: Element, direction: number, done: () => void) {
  if (!canAnimate()) {
    done();
    return;
  }
  void waapi
    .animate(el as HTMLElement, {
      opacity: [1, 0],
      transform: ["translate3d(0, 0, 0)", `translate3d(0, ${direction * -80}%, 0)`],
      duration: 180,
      ease: INK_EXIT,
    })
    .then(done);
}

function slideDrawer(
  dialog: HTMLDialogElement,
  transform: string | string[],
  timing: MotionTiming,
  onDone?: () => void,
) {
  track(dialog, waapi.animate(dialog, { transform, ...timing }), () => {
    dialog.style.removeProperty("transform");
    onDone?.();
  });
}

/** Slides a native top-layer <dialog> drawer open with the unified page spring. */
export function animateDrawerOpen(dialog: HTMLDialogElement) {
  const resuming = retargetable.has(dialog);
  freeze(dialog);
  if (!dialog.open) dialog.showModal();
  dialog.dataset.visible = "";
  if (!canAnimate()) return;

  const to = "translate3d(0, 0, 0)";
  slideDrawer(dialog, resuming ? to : ["translate3d(100%, 0, 0)", to], getMotionPreset("page"));
}

/** Slides a drawer closed from wherever it is, then invokes `onClosed` to close the modal. */
export function animateDrawerClose(dialog: HTMLDialogElement, onClosed: () => void) {
  const closing = dialog.dataset.visible === undefined && retargetable.has(dialog);
  if (closing) return;

  freeze(dialog);
  delete dialog.dataset.visible;
  if (canAnimate()) {
    slideDrawer(dialog, "translate3d(100%, 0, 0)", { duration: 180, ease: INK_EXIT }, onClosed);
  } else {
    onClosed();
  }
}

export function stopDrawerAnimation(dialog: HTMLDialogElement) {
  freeze(dialog);
  delete dialog.dataset.visible;
  dialog.style.removeProperty("transform");
}
