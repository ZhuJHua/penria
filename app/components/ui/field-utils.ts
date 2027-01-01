import { injectFieldRootContext } from "reka-ui";
import {
  type ComputedRef,
  computed,
  type HTMLAttributes,
  type InjectionKey,
  inject,
  type MaybeRefOrGetter,
  provide,
  type Ref,
  toValue,
} from "vue";

export type UiClassValue = HTMLAttributes["class"];

export const ICON_STROKE_WIDTH = 1.65;

export interface ControlHandle<T extends HTMLElement = HTMLElement> {
  readonly element: T | null;
  focus(options?: FocusOptions): void;
  blur(): void;
}

export interface FieldBridgeContext {
  readonly id: Readonly<Ref<string>>;
  readonly labelId: Readonly<Ref<string | undefined>>;
  readonly describedBy: Readonly<Ref<string | undefined>>;
}

const FIELD_BRIDGE_KEY: InjectionKey<FieldBridgeContext> = Symbol("PenriaFieldBridge");

export function provideFieldBridgeContext(context: FieldBridgeContext): void {
  provide(FIELD_BRIDGE_KEY, context);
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

export function useFieldControlId(
  explicitId?: MaybeRefOrGetter<string | undefined>,
): ComputedRef<string | undefined> {
  const bridge = inject(FIELD_BRIDGE_KEY, null);
  const rekaField = injectFieldRootContext(null);
  return computed(() => toValue(explicitId) || bridge?.id.value || rekaField?.fieldId.value);
}

export function useFieldLabelledBy(
  explicitLabelledBy?: MaybeRefOrGetter<string | undefined>,
): ComputedRef<string | undefined> {
  const bridge = inject(FIELD_BRIDGE_KEY, null);
  const rekaField = injectFieldRootContext(null);
  return computed(() =>
    mergeAriaIds(toValue(explicitLabelledBy), bridge?.labelId.value, rekaField?.labelId.value),
  );
}

export function useFieldDescribedBy(
  explicitDescribedBy?: MaybeRefOrGetter<string | undefined>,
): ComputedRef<string | undefined> {
  const bridge = inject(FIELD_BRIDGE_KEY, null);
  const rekaField = injectFieldRootContext(null);
  return computed(() =>
    mergeAriaIds(
      toValue(explicitDescribedBy),
      bridge?.describedBy.value,
      rekaField?.describedBy.value,
    ),
  );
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
