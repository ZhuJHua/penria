import { createContext } from "reka-ui";
import { type ComputedRef, computed, type HTMLAttributes, reactive, useAttrs } from "vue";

export type UiClassValue = HTMLAttributes["class"];

export const ICON_STROKE_WIDTH = 1.65;

export interface ControlHandle<T extends HTMLElement = HTMLElement> {
  readonly element: T | null;
  focus(options?: FocusOptions): void;
  blur(): void;
}

export function controlHandle<T extends HTMLElement>(element: () => T | null): ControlHandle<T> {
  return {
    get element() {
      return element();
    },
    focus: (options) => element()?.focus(options),
    blur: () => element()?.blur(),
  };
}

/** Date fields have several focusable segments and can hold typing that is not yet a value. */
export interface DateControlHandle {
  focus(): void;
  /** Drops typing that never became a value. */
  reset(): void;
}

/** Props every form control shares. Each falls back to the surrounding Field. */
export interface FieldControlProps {
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
}

export interface TextControlProps extends FieldControlProps {
  readonly?: boolean;
  monospace?: boolean;
  class?: UiClassValue;
}

export interface InputProps extends TextControlProps {
  size?: "default" | "compact";
}

export interface DatePickerProps extends Omit<InputProps, "monospace"> {
  modelValue: string;
  min?: string;
  max?: string;
  clearable?: boolean;
}

export const [injectFieldContext, provideFieldContext] = createContext<{
  id: ComputedRef<string>;
  labelId: ComputedRef<string | undefined>;
  describedBy: ComputedRef<string | undefined>;
  disabled: ComputedRef<boolean>;
  required: ComputedRef<boolean>;
  invalid: ComputedRef<boolean>;
}>("PenriaField");

export function useFieldControl(props: FieldControlProps) {
  const field = injectFieldContext(null);
  return reactive({
    id: computed(() => props.id ?? field?.id.value),
    labelId: computed(() => field?.labelId.value),
    describedBy: computed(() => field?.describedBy.value),
    disabled: computed(() => props.disabled || Boolean(field?.disabled.value)),
    required: computed(() => props.required || Boolean(field?.required.value)),
    invalid: computed(() => props.invalid ?? Boolean(field?.invalid.value)),
  });
}

export function useTextControl(props: TextControlProps) {
  const attrs = useAttrs();
  const field = useFieldControl(props);
  return computed(() => ({
    ...attrs,
    id: field.id,
    name: props.name,
    disabled: field.disabled,
    readonly: props.readonly,
    required: field.required || undefined,
    "aria-invalid": field.invalid || undefined,
    "aria-describedby": mergeAriaIds(
      attrs["aria-describedby"] as string | undefined,
      field.describedBy,
    ),
  }));
}

export function mergeAriaIds(...ids: Array<string | undefined>): string | undefined {
  return ids.filter(Boolean).join(" ") || undefined;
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
