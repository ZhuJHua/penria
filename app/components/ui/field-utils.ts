import type { HTMLAttributes } from "vue";

export type UiClassValue = HTMLAttributes["class"];

export const ICON_STROKE_WIDTH = 1.65;

export interface ControlHandle<T extends HTMLElement = HTMLElement> {
  readonly element: T | null;
  focus(options?: FocusOptions): void;
  blur(): void;
}

export function mergeAriaIds(...values: Array<string | undefined | null>): string | undefined {
  const seen = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    for (const token of value.trim().split(/\s+/)) {
      if (token) seen.add(token);
    }
  }
  return seen.size > 0 ? [...seen].join(" ") : undefined;
}

export function resolveControlElement<T extends HTMLElement = HTMLElement>(
  source: unknown,
): T | null {
  if (!source) return null;
  if (source instanceof HTMLElement) return source as T;
  if (typeof source === "object" && "$el" in source && source.$el instanceof HTMLElement) {
    return source.$el as T;
  }
  return null;
}
