interface RouteLike {
  path: string;
  params: Record<string, unknown>;
}

export interface TitleMetrics {
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
  singleLine: boolean;
}

export interface TitleFlip {
  dx: number;
  dy: number;
  scale: number;
  fadeIn: boolean;
}

const POST_LIST_PATH = /^\/(?:archives\/?|(?:categories|tags)\/.+)?$/;
const MAX_SIBLINGS_PER_SIDE = 12;
const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

function postSlug({ path, params }: RouteLike): string | null {
  return path.startsWith("/posts/") && typeof params.slug === "string" ? params.slug : null;
}

/** Only navigations between a post and a page that lists post titles share a title. */
export function resolveMorphingPostSlug(to: RouteLike, from: RouteLike): string | null {
  if (POST_LIST_PATH.test(from.path)) return postSlug(to);
  if (POST_LIST_PATH.test(to.path)) return postSlug(from);
  return null;
}

export function isRectVisible(
  rect: Pick<TitleMetrics, "top" | "height">,
  viewportHeight: number,
): boolean {
  return rect.height > 0 && rect.top + rect.height > 0 && rect.top < viewportHeight;
}

export function isSingleLineBox(height: number, lineHeight: number, fontSize: number): boolean {
  const effectiveLineHeight =
    Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : fontSize * 1.4;
  return effectiveLineHeight > 0 && height <= effectiveLineHeight * 1.5;
}

/**
 * Computes a GPU-only FLIP transform from the outgoing title to the incoming one.
 * Single-line pairs scale uniformly by font-size ratio; wrapped titles translate only
 * (with a brief opacity blend) to avoid vertical squashing and line-break ghosting.
 */
export function computeTitleFlip(
  from: TitleMetrics,
  to: TitleMetrics,
  viewportHeight: number,
): TitleFlip | null {
  if (!isRectVisible(from, viewportHeight) || !isRectVisible(to, viewportHeight)) {
    return null;
  }

  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const scaleSingleLine = from.singleLine && to.singleLine && from.fontSize > 0 && to.fontSize > 0;
  const rawScale = scaleSingleLine ? from.fontSize / to.fontSize : 1;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, rawScale));

  if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scale - 1) < 0.01) {
    return null;
  }

  return {
    dx,
    dy,
    scale,
    fadeIn: !scaleSingleLine,
  };
}

function isAnimatableElement(node: Element): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  const tag = node.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE") return false;
  return !node.classList.contains("sr-only");
}

/**
 * Collects elements inside `root` to fade in around an animating title without touching
 * the title or its ancestor chain. Expands `.penria-prose` into direct children so long
 * articles never promote a multi-thousand-pixel layer onto mobile GPUs.
 */
export function collectFadeCandidates(
  root: HTMLElement,
  title?: HTMLElement | null,
): HTMLElement[] {
  const raw: HTMLElement[] = [];

  if (!title || !root.contains(title)) {
    for (const child of root.children) {
      if (isAnimatableElement(child)) raw.push(child);
    }
  } else {
    let cursor: HTMLElement | null = title;
    while (cursor && cursor !== root) {
      const parent: HTMLElement | null = cursor.parentElement;
      if (!parent) break;
      const children = [...parent.children];
      const index = children.indexOf(cursor);
      const start = Math.max(0, index - MAX_SIBLINGS_PER_SIDE);
      const end = Math.min(children.length, index + MAX_SIBLINGS_PER_SIDE + 1);
      for (let i = start; i < end; i++) {
        const sibling = children[i];
        if (sibling && sibling !== cursor && isAnimatableElement(sibling)) {
          raw.push(sibling);
        }
      }
      cursor = parent;
    }
  }

  const expanded: HTMLElement[] = [];
  for (const el of raw) {
    if (el.classList.contains("penria-prose")) {
      let added = 0;
      for (const child of el.children) {
        if (isAnimatableElement(child)) {
          expanded.push(child);
          added++;
          if (added >= MAX_SIBLINGS_PER_SIDE) break;
        }
      }
    } else {
      expanded.push(el);
    }
  }
  return expanded;
}

const supersededNavigations = new WeakSet<object>();

export function markSupersededNavigation(route: object) {
  supersededNavigations.add(route);
}

export function isSupersededNavigation(route: object): boolean {
  return supersededNavigations.has(route);
}

let activeTransitionCount = 0;
let idlePromise: Promise<void> | null = null;
let resolveIdle: (() => void) | null = null;

export function beginPageTransition(): number {
  activeTransitionCount++;
  if (!idlePromise) {
    idlePromise = new Promise<void>((resolve) => {
      resolveIdle = resolve;
    });
  }
  return activeTransitionCount;
}

export function endPageTransition(token?: number) {
  if (token !== undefined && token !== activeTransitionCount) return;
  const finish = resolveIdle;
  idlePromise = null;
  resolveIdle = null;
  finish?.();
}

export function isPageTransitionActive(): boolean {
  return idlePromise !== null;
}

export function whenPageTransitionIdle(): Promise<void> {
  return idlePromise ?? Promise.resolve();
}
