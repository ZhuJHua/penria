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
  // `line-height: normal` parses to NaN.
  return height <= (lineHeight || fontSize * 1.4) * 1.5;
}

/**
 * Computes a GPU-only FLIP transform from the outgoing title to the incoming one.
 * Single-line pairs scale uniformly by font-size ratio; wrapped titles translate only
 * (with a brief opacity blend) to avoid vertical squashing and line-break ghosting.
 */
export function computeTitleFlip(from: TitleMetrics, to: TitleMetrics): TitleFlip | null {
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

function isSkipped(node: Element): boolean {
  return /^(SCRIPT|STYLE|TEMPLATE)$/.test(node.tagName) || node.classList.contains("sr-only");
}

/** Splitting text or code would animate stray inline fragments instead of the whole block. */
function isIndivisible(el: Element): boolean {
  return (
    el.childElementCount === 0 ||
    el.tagName === "PRE" ||
    [...el.childNodes].some((node) => node instanceof Text && node.data.trim() !== "")
  );
}

/**
 * Collects the on-screen blocks inside `root`, leaving out `title` and its ancestors. Blocks
 * taller than the viewport are split into their children, so a long article never becomes one
 * multi-thousand-pixel layer on a mobile GPU.
 */
export function collectVisibleBlocks(
  root: Element,
  title: HTMLElement | null,
  viewportHeight: number,
): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  for (const child of root.children) {
    if (!(child instanceof HTMLElement) || child === title || isSkipped(child)) continue;
    const rect = child.getBoundingClientRect();
    if (!isRectVisible(rect, viewportHeight)) continue;
    if (child.contains(title) || (rect.height > viewportHeight && !isIndivisible(child))) {
      blocks.push(...collectVisibleBlocks(child, title, viewportHeight));
    } else {
      blocks.push(child);
    }
  }
  return blocks;
}
