<script lang="ts">
import { cn, tv } from "../tv";

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

const segmentedControlStyles = tv({
  slots: {
    group: "relative isolate group/ink flex flex-wrap items-center min-w-0",
    item: [
      "inline-flex items-center justify-center gap-1.5 max-w-full text-start",
      "min-h-touch md:min-h-button pointer-coarse:min-h-touch py-1",
      "border rounded-control text-secondary text-control font-ui-medium tracking-[0.02em] wrap-anywhere",
      "transition-[scale,color,background-color,border-color] duration-fast ease-ink",
      "motion-safe:active:not-disabled:scale-[0.985]",
      "hover:not-disabled:bg-inset hover:not-disabled:text-ink",
      "group-data-[ink-ready]/ink:hover:not-disabled:bg-transparent",
      "data-[state=on]:bg-inset data-[state=on]:text-ink data-[state=on]:font-ui-semibold",
      "group-data-[ink-ready]/ink:data-[state=on]:bg-transparent",
      "disabled:text-metadata disabled:opacity-65 disabled:cursor-default",
    ],
  },
  variants: {
    variant: {
      pill: {
        group: "gap-1",
        item: "px-2 md:px-2.5 border-hairline data-[state=on]:border-control-edge",
      },
      underline: {
        group: "gap-2",
        item: "px-2.5 border-transparent data-[state=on]:border-hairline group-data-[ink-ready]/ink:data-[state=on]:border-transparent",
      },
    },
    size: {
      default: {},
      compact: {
        item: "min-h-7 md:min-h-7 px-2 md:px-2 py-0.5 text-meta",
      },
    },
    divided: {
      true: {
        group: "pb-4 border-b border-hairline transition-[border-color] duration-theme ease-out",
      },
    },
    invalid: {
      true: {
        item: "border-danger-accent data-[state=on]:border-danger-accent",
      },
    },
  },
});
</script>

<script setup lang="ts" generic="T extends string">
import { type AcceptableValue, ToggleGroupItem, ToggleGroupRoot } from "reka-ui";
import { type ComponentPublicInstance, computed, ref } from "vue";
import {
  type FieldControlProps,
  resolveControlElement,
  type UiClassValue,
  useFieldControl,
} from "../field";
import { useInkIndicator } from "../ink-indicator";

const props = withDefaults(
  defineProps<
    Pick<FieldControlProps, "disabled" | "invalid"> & {
      /** Names the group when no Field label does. */
      label?: string;
      options: readonly SegmentedOption<T>[];
      modelValue: T;
      /** "pill" sets a value; "underline" switches or filters the view below it. */
      variant?: "pill" | "underline";
      size?: "default" | "compact";
      /** Draws a rule between the control and the view below it. */
      divided?: boolean;
      class?: UiClassValue;
    }
  >(),
  {
    variant: "pill",
    size: "default",
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const field = useFieldControl(props);
const rootRef = ref<ComponentPublicInstance | null>(null);
const styles = computed(() =>
  segmentedControlStyles({
    variant: props.variant,
    size: props.size,
    divided: props.divided,
    invalid: field.invalid,
  }),
);

useInkIndicator(
  computed(() => resolveControlElement(rootRef.value)),
  () => JSON.stringify([props.modelValue, ...props.options.map((o) => o.label)]),
  props.variant === "pill" ? "fill" : "underline",
);

/** Pressing the active item would clear a ToggleGroup; here one option is always on. */
function handleUpdate(value: AcceptableValue | AcceptableValue[]) {
  if (value) emit("update:modelValue", value as T);
}
</script>

<template>
  <ToggleGroupRoot
    ref="rootRef"
    type="single"
    :disabled="field.disabled"
    :model-value="props.modelValue"
    :aria-labelledby="field.labelId"
    :aria-label="field.labelId ? undefined : props.label"
    :aria-describedby="field.describedBy"
    :aria-invalid="field.invalid ? 'true' : undefined"
    data-ink-group=""
    :data-ink-pill="props.variant === 'pill' ? '' : undefined"
    :class="cn(styles.group(), props.class)"
    @update:model-value="handleUpdate"
  >
    <ToggleGroupItem
      v-for="option in props.options"
      :key="option.value"
      :value="option.value"
      :disabled="field.disabled || option.disabled"
      :class="styles.item()"
    >
      {{ option.label }}
    </ToggleGroupItem>
  </ToggleGroupRoot>
</template>
