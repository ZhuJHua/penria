import {
  animateEntrance,
  animateTitleFlip,
  combineHandles,
  type MotionHandle,
} from "~/utils/motion";
import {
  collectVisibleBlocks,
  computeTitleFlip,
  isRectVisible,
  isSingleLineBox,
  type TitleMetrics,
} from "~/utils/post-morph";

const FADE_DURATION_MS = 230;
const FADE_DELAY_MS = 30;
/** Holds the text back until a travelling title has mostly cleared it. */
const FADE_DELAY_BEHIND_TITLE_MS = 190;

export function findArticleTitle(): HTMLElement | null {
  return document.querySelector<HTMLElement>("#main .penria-post-title");
}

function measureTitle(el: HTMLElement): TitleMetrics {
  const { left, top, width, height } = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const fontSize = Number.parseFloat(style.fontSize);
  const lineHeight = Number.parseFloat(style.lineHeight);
  return {
    left,
    top,
    width,
    height,
    fontSize,
    singleLine: isSingleLineBox(height, lineHeight, fontSize),
  };
}

/** Measures a title about to be replaced, or null when the visitor cannot see it. */
export function captureTitle(el: HTMLElement | null): TitleMetrics | null {
  if (!el) return null;
  const metrics = measureTitle(el);
  return isRectVisible(metrics, window.innerHeight) ? metrics : null;
}

/**
 * Fades in the page content that was just rendered, carrying the title over from where the
 * previous view showed it. Call before the new view is painted.
 */
export function playContentEntrance(
  from: TitleMetrics | null,
  nextTitle: HTMLElement | null,
): MotionHandle | null {
  const content = [...document.querySelectorAll("#main [data-public-content]")].at(-1);
  if (!content) return null;

  const viewportHeight = window.innerHeight;
  const to = from && captureTitle(nextTitle);
  // A shared title that has not moved stays put instead of fading in with the rest.
  const title = to ? nextTitle : null;
  const flip = from && to ? computeTitleFlip(from, to) : null;
  const blocks = collectVisibleBlocks(content, title, viewportHeight);

  const handles: MotionHandle[] = [];
  if (title && flip) handles.push(animateTitleFlip(title, flip));
  if (blocks.length > 0) {
    const travels = flip !== null && to !== null && Math.abs(flip.dy) > to.height;
    handles.push(
      animateEntrance(blocks, {
        duration: FADE_DURATION_MS,
        delay: travels ? FADE_DELAY_BEHIND_TITLE_MS : title ? FADE_DELAY_MS : 0,
      }),
    );
  }
  return handles.length > 0 ? combineHandles(handles) : null;
}
