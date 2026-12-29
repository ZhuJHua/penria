import { animateEntrance, type MotionHandle } from "~/utils/motion";

export function isRectVisible(rect: DOMRect): boolean {
  return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
}

/** Splitting text or code would animate stray inline fragments instead of the whole block. */
function isIndivisible(el: Element): boolean {
  return (
    el.childElementCount === 0 ||
    el.tagName === "PRE" ||
    [...el.childNodes].some((node) => node instanceof Text && node.data.trim() !== "")
  );
}

/** Splits blocks taller than the viewport, so a long article never becomes one huge GPU layer. */
function collectVisibleBlocks(root: Element): Element[] {
  return [...root.children].flatMap((child) => {
    const rect = child.getBoundingClientRect();
    if (!isRectVisible(rect)) return [];
    return rect.height > window.innerHeight && !isIndivisible(child)
      ? collectVisibleBlocks(child)
      : [child];
  });
}

/** Fades in the page content that was just rendered. Call before it is painted. */
export function playContentEntrance(): MotionHandle {
  const content = [...document.querySelectorAll("#main [data-public-content]")].at(-1);
  return animateEntrance(content ? collectVisibleBlocks(content) : []);
}
