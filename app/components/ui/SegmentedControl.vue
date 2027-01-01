<script lang="ts">
import { cn, tv } from "./tv";

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

const segmentedControlStyles = tv({
  slots: {
    group: "relative isolate group/ink flex flex-wrap gap-1 min-w-0",
    item: [
      "inline-flex items-center justify-center gap-1.5 flex-[0_1_auto] max-w-full text-start",
      "min-h-11 md:min-h-9 pointer-coarse:min-h-11 px-2 md:px-2.5 py-1",
      "border border-hairline rounded-control text-secondary text-control font-ui-medium tracking-[0.02em] wrap-anywhere no-underline",
      "transition-[scale,color,background-color,border-color] duration-160 ease-ink",
      "motion-safe:active:not-disabled:scale-[0.985]",
      "hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline",
      "group-data-[ink-ready]/ink:hover:not-disabled:bg-transparent group-data-[ink-ready]/ink:hover:not-disabled:text-ink",
      "data-[state=on]:bg-inset data-[state=on]:border-control-edge data-[state=on]:text-ink data-[state=on]:font-ui-semibold",
      "group-data-[ink-ready]/ink:data-[state=on]:bg-transparent",
      "disabled:text-metadata disabled:opacity-65 disabled:cursor-default",
    ],
  },
  variants: {
    invalid: {
      true: {
        item: "border-danger-accent data-[state=on]:border-danger-accent",
      },
    },
  },
});
</script>

<script setup lang="ts" generic="T extends string">
import {
  type AcceptableValue,
  injectFieldRootContext,
  ToggleGroupItem,
  ToggleGroupRoot,
} from "reka-ui";
import { computed, ref } from "vue";
import { useInkIndicator } from "~/composables/useInkIndicator";
import {
  resolveControlElement,
  type UiClassValue,
  useFieldDescribedBy,
  useFieldLabelledBy,
} from "./field-utils";

defineOptions({ fieldGroup: true });

const props = withDefaults(
  defineProps<{
    groupId: string;
    label?: string;
    options: readonly SegmentedOption<T>[];
    modelValue: T;
    disabled?: boolean;
    invalid?: boolean;
    describedBy?: string;
    ariaLabel?: string;
    ariaLabelledby?: string;
    class?: UiClassValue;
  }>(),
  {
    disabled: false,
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const fieldContext = injectFieldRootContext(null);
const isDisabled = computed(() => Boolean(props.disabled || fieldContext?.disabled.value));
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);
const resolvedDescribedBy = useFieldDescribedBy(() => props.describedBy);
const resolvedLabelledBy = useFieldLabelledBy(() => props.ariaLabelledby);

const groupRef = ref<HTMLElement | null>(null);
const styles = computed(() => segmentedControlStyles({ invalid: isInvalid.value }));

useInkIndicator(
  groupRef,
  () => JSON.stringify([props.modelValue, ...props.options.map((o) => o.label)]),
  "fill",
);

function setGroupRef(el: unknown) {
  groupRef.value = resolveControlElement(el);
}

function handleUpdate(value: AcceptableValue | AcceptableValue[]) {
  if (typeof value === "string" && value.length > 0) {
    emit("update:modelValue", value as T);
  }
}
</script>

<template>
  <ToggleGroupRoot
    :ref="setGroupRef"
    type="single"
    :roving-focus="true"
    :disabled="isDisabled"
    :model-value="props.modelValue"
    :aria-labelledby="resolvedLabelledBy"
    :aria-label="resolvedLabelledBy ? props.ariaLabel : (props.ariaLabel ?? props.label)"
    :aria-describedby="resolvedDescribedBy"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :data-invalid="isInvalid ? '' : undefined"
    :data-ink-group="props.groupId"
    data-ink-pill=""
    :class="cn(styles.group(), props.class)"
    @update:model-value="handleUpdate"
  >
    <ToggleGroupItem
      v-for="option in props.options"
      :key="option.value"
      :value="option.value"
      :disabled="isDisabled || option.disabled"
      :data-active="option.value === props.modelValue ? 'true' : undefined"
      :class="styles.item()"
    >
      {{ option.label }}
    </ToggleGroupItem>
  </ToggleGroupRoot>
</template>
