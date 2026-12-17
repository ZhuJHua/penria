interface FloatingOptions {
  placement?: "bottom-start" | "bottom-end" | "top-center" | "bottom-start-flip";
  gap?: number;
  padding?: number;
  respectHeader?: boolean;
}

export function computeFloatingPosition(
  anchorRect: DOMRect,
  { width, height }: { width: number; height: number },
  {
    placement = "bottom-start",
    gap = 4,
    padding = 12,
    respectHeader = false,
  }: FloatingOptions = {},
) {
  const headerHeight = respectHeader
    ? Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--header-height"),
      ) || 0
    : 0;
  const minTop = respectHeader ? Math.max(padding, headerHeight + 8) : padding;
  const maxRight = window.innerWidth - padding;
  const maxBottom = window.innerHeight - padding;
  const above = anchorRect.top - gap - minTop;
  const below = maxBottom - anchorRect.bottom - gap;
  const useTop =
    placement === "top-center"
      ? above >= height || above >= below
      : below < height && above > below;
  const top = useTop ? anchorRect.top - gap - height : anchorRect.bottom + gap;

  let left = anchorRect.left;
  if (placement === "top-center") left += (anchorRect.width - width) / 2;
  if (
    placement === "bottom-end" ||
    (placement === "bottom-start-flip" && left + width > maxRight)
  ) {
    left = anchorRect.right - width;
  }

  return {
    left: Math.max(padding, Math.min(left, maxRight - width)),
    top: Math.max(minTop, Math.min(top, maxBottom - height)),
  };
}
