import { animateEntrance, type MotionHandle } from "~/utils/motion";

export function isRectVisible(
  rect: Pick<DOMRect, "top" | "height">,
  viewportHeight: number,
): boolean {
  return rect.height > 0 && rect.top + rect.height > 0 && rect.top < viewportHeight;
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
 * Collects the on-screen blocks inside `root`, splitting any taller than the viewport into its
 * children, so a long article never becomes one multi-thousand-pixel layer on a mobile GPU.
 */
function collectVisibleBlocks(root: Element, viewportHeight: number): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  for (const child of root.children) {
    if (!(child instanceof HTMLElement) || isSkipped(child)) continue;
    const rect = child.getBoundingClientRect();
    if (!isRectVisible(rect, viewportHeight)) continue;
    if (rect.height > viewportHeight && !isIndivisible(child)) {
      blocks.push(...collectVisibleBlocks(child, viewportHeight));
    } else {
      blocks.push(child);
    }
  }
  return blocks;
}

/** Fades in the page content that was just rendered. Call before it is painted. */
export function playContentEntrance(): MotionHandle {
  const content = [...document.querySelectorAll("#main [data-public-content]")].at(-1);
  return animateEntrance(content ? collectVisibleBlocks(content, window.innerHeight) : [], {
    duration: 230,
  });
}
