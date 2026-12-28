import { spring } from "animejs/easings/spring";
import { stagger } from "animejs/utils";
import { type WAAPIAnimation, waapi } from "animejs/waapi";
import { prefersReducedMotion } from "~/utils/format";
import type { TitleFlip } from "~/utils/post-morph";

export const INK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const INK_EXIT = "cubic-bezier(0.4, 0, 1, 1)";

type MotionPresetName = "page" | "snappy" | "pop";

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
  pop: {
    params: { bounce: 0.42, duration: 260 },
    maxDuration: 420,
    fallbackDuration: 340,
  },
};

let linearEasingSupported: boolean | undefined;
const presetCache = new Map<MotionPresetName, MotionTiming>();

export function supportsWaapi(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
}

function supportsLinearEasing(): boolean {
  if (linearEasingSupported !== undefined) return linearEasingSupported;
  if (typeof document === "undefined" || !supportsWaapi()) {
    linearEasingSupported = false;
    return false;
  }
  try {
    document.createElement("div").animate({ opacity: 0 }, { easing: "linear(0, 1)" }).cancel();
    linearEasingSupported = true;
  } catch {
    linearEasingSupported = false;
  }
  return linearEasingSupported;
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
    const ratio = total > 0 ? duration / total : 1;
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

function createNoopHandle(): MotionHandle {
  return { finished: Promise.resolve(), cancel: () => {} };
}

function wrapRevertingAnimations(
  animations: WAAPIAnimation[],
  onCleanup?: () => void,
): MotionHandle {
  if (animations.length === 0) {
    onCleanup?.();
    return createNoopHandle();
  }

  let settled = false;
  let resolveDone!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const finish = () => {
    if (settled) return;
    settled = true;
    for (const anim of animations) {
      try {
        anim.revert();
      } catch {}
    }
    onCleanup?.();
    resolveDone();
  };

  void Promise.allSettled(animations.map((anim) => Promise.resolve(anim))).then(finish);
  return { finished, cancel: finish };
}

/** GPU-only spring FLIP for the shared post title across list and article routes. */
export function animateTitleFlip(el: HTMLElement, flip: TitleFlip): MotionHandle {
  if (!supportsWaapi() || prefersReducedMotion()) return createNoopHandle();

  const prevOrigin = el.style.transformOrigin;
  const prevWillChange = el.style.willChange;
  el.style.transformOrigin = "0 0";
  el.style.willChange = "transform";

  const fromTransform =
    flip.scale === 1
      ? `translate3d(${flip.dx}px, ${flip.dy}px, 0)`
      : `translate3d(${flip.dx}px, ${flip.dy}px, 0) scale(${flip.scale})`;
  const toTransform = flip.scale === 1 ? "translate3d(0, 0, 0)" : "translate3d(0, 0, 0) scale(1)";

  const timing = getMotionPreset("page");
  const animations: WAAPIAnimation[] = [
    waapi.animate(el, {
      transform: [fromTransform, toTransform],
      duration: timing.duration,
      ease: timing.ease,
    }),
  ];

  if (flip.fadeIn) {
    animations.push(
      waapi.animate(el, {
        opacity: [0.68, 1],
        duration: 140,
        ease: "ease-out",
      }),
    );
  }

  return wrapRevertingAnimations(animations, () => {
    el.style.transformOrigin = prevOrigin;
    el.style.willChange = prevWillChange;
  });
}

/** Soft GPU rise-and-fade for page content entrances and paginated lists. */
export function animateEntrance(
  targets: readonly HTMLElement[],
  options: { delay?: number; staggerMs?: number; duration?: number; offsetY?: number } = {},
): MotionHandle {
  if (targets.length === 0 || !supportsWaapi() || prefersReducedMotion()) return createNoopHandle();

  const { delay = 0, staggerMs = 0, duration = 240, offsetY = 8 } = options;
  const delayOption = staggerMs > 0 ? stagger(staggerMs, { start: delay }) : delay;
  const anim = waapi.animate([...targets], {
    opacity: [0, 1],
    transform: [`translate3d(0, ${offsetY}px, 0)`, "translate3d(0, 0, 0)"],
    duration,
    delay: delayOption,
    ease: INK_EASE,
  });

  return wrapRevertingAnimations([anim]);
}

const activeIndicators = new WeakMap<HTMLElement, WAAPIAnimation>();

/** Spring-driven transform transition for sliding ink indicators (tabs, segmented controls, TOC). */
export function animateIndicator(el: HTMLElement, toTransform: string) {
  if (!supportsWaapi() || prefersReducedMotion()) {
    cancelIndicator(el);
    el.style.transform = toTransform;
    return;
  }

  const timing = getMotionPreset("snappy");
  const anim = waapi.animate(el, {
    transform: toTransform,
    duration: timing.duration,
    ease: timing.ease,
  });
  activeIndicators.set(el, anim);
  void Promise.resolve(anim).then(() => {
    if (activeIndicators.get(el) === anim) activeIndicators.delete(el);
  });
}

export function cancelIndicator(el: HTMLElement) {
  const prev = activeIndicators.get(el);
  if (!prev) return;
  activeIndicators.delete(el);
  try {
    prev.cancel();
  } catch {}
}

/** Tactile spring heart pop + expanding ink ring for article likes. */
export function animateLikePop(heartEl: HTMLElement) {
  if (!supportsWaapi() || prefersReducedMotion()) return;

  const pop = getMotionPreset("pop");
  const heartAnim = waapi.animate(heartEl, {
    transform: ["scale(1)", "scale(0.82)", "scale(1.18)", "scale(1)"],
    duration: pop.duration,
    ease: pop.ease,
  });
  void Promise.resolve(heartAnim).then(() => {
    try {
      heartAnim.revert();
    } catch {}
  });

  const ring = document.createElement("span");
  ring.setAttribute("aria-hidden", "true");
  ring.style.cssText =
    "position:absolute;inset:-5px;border:1px solid currentColor;border-radius:50%;pointer-events:none;";
  heartEl.append(ring);

  const ringAnim = waapi.animate(ring, {
    opacity: [0.6, 0],
    transform: ["scale(0.5)", "scale(1.35)"],
    duration: 400,
    ease: INK_EASE,
  });
  void Promise.resolve(ringAnim).then(() => {
    ring.remove();
  });
}

/** Vertical spring roll for changing numeric counters (likes). */
export function animateRollEnter(el: Element, direction: number, done: () => void) {
  if (!(el instanceof HTMLElement) || !supportsWaapi() || prefersReducedMotion()) {
    done();
    return;
  }
  const timing = getMotionPreset("snappy");
  const anim = waapi.animate(el, {
    opacity: [0, 1],
    transform: [`translate3d(0, ${direction * 80}%, 0)`, "translate3d(0, 0, 0)"],
    duration: timing.duration,
    ease: timing.ease,
  });
  void Promise.resolve(anim).then(() => {
    try {
      anim.revert();
    } catch {}
    done();
  });
}

export function animateRollLeave(el: Element, direction: number, done: () => void) {
  if (!(el instanceof HTMLElement) || !supportsWaapi() || prefersReducedMotion()) {
    done();
    return;
  }
  const anim = waapi.animate(el, {
    opacity: [1, 0],
    transform: ["translate3d(0, 0, 0)", `translate3d(0, ${direction * -80}%, 0)`],
    duration: 180,
    ease: INK_EXIT,
  });
  void Promise.resolve(anim).then(() => {
    try {
      anim.revert();
    } catch {}
    done();
  });
}

const activeDrawers = new WeakMap<HTMLDialogElement, WAAPIAnimation>();

function cancelDrawerAnimation(dialog: HTMLDialogElement) {
  const prev = activeDrawers.get(dialog);
  if (!prev) return;
  activeDrawers.delete(dialog);
  try {
    prev.cancel();
  } catch {}
}

/** Slides a native top-layer <dialog> drawer open with the unified page spring. */
export function animateDrawerOpen(dialog: HTMLDialogElement) {
  cancelDrawerAnimation(dialog);
  if (!dialog.open) dialog.showModal();

  if (!supportsWaapi() || prefersReducedMotion()) {
    dialog.style.removeProperty("transform");
    dialog.dataset.visible = "";
    return;
  }

  dialog.dataset.visible = "";
  const timing = getMotionPreset("page");
  const anim = waapi.animate(dialog, {
    transform: ["translate3d(100%, 0, 0)", "translate3d(0, 0, 0)"],
    duration: timing.duration,
    ease: timing.ease,
  });
  activeDrawers.set(dialog, anim);
  void Promise.resolve(anim).then(() => {
    if (activeDrawers.get(dialog) !== anim) return;
    activeDrawers.delete(dialog);
    try {
      anim.revert();
    } catch {}
    dialog.style.removeProperty("transform");
  });
}

/** Slides a native <dialog> drawer closed, then invokes `onClosed` to close the modal cleanly. */
export function animateDrawerClose(dialog: HTMLDialogElement, onClosed: () => void) {
  cancelDrawerAnimation(dialog);
  delete dialog.dataset.visible;

  if (!dialog.open || !supportsWaapi() || prefersReducedMotion()) {
    dialog.style.removeProperty("transform");
    onClosed();
    return;
  }

  const anim = waapi.animate(dialog, {
    transform: ["translate3d(0, 0, 0)", "translate3d(100%, 0, 0)"],
    duration: 180,
    ease: INK_EXIT,
  });
  activeDrawers.set(dialog, anim);
  void Promise.resolve(anim).then(() => {
    if (activeDrawers.get(dialog) !== anim) return;
    activeDrawers.delete(dialog);
    try {
      anim.revert();
    } catch {}
    dialog.style.removeProperty("transform");
    onClosed();
  });
}

export function stopDrawerAnimation(dialog: HTMLDialogElement) {
  cancelDrawerAnimation(dialog);
  delete dialog.dataset.visible;
  dialog.style.removeProperty("transform");
}
