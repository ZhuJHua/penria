<script lang="ts">
import { cn, tv } from "./tv";

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

const segmentedControlStyles = tv({
  slots: {
    fieldset: "border-0 m-0 p-0 min-w-0",
    group: "relative isolate group/ink flex flex-wrap gap-1",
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
});
</script>

<script setup lang="ts" generic="T extends string">
import { type AcceptableValue, ToggleGroupItem, ToggleGroupRoot } from "reka-ui";
import { ref } from "vue";
import { useInkIndicator } from "~/composables/useInkIndicator";
import { resolveControlElement, type UiClassValue } from "./field-utils";

const props = defineProps<{
  groupId: string;
  label: string;
  options: readonly SegmentedOption<T>[];
  modelValue: T;
  disabled?: boolean;
  class?: UiClassValue;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const groupRef = ref<HTMLElement | null>(null);
const styles = segmentedControlStyles();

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
  <fieldset :class="cn(styles.fieldset(), props.class)">
    <legend class="sr-only">{{ props.label }}</legend>
    <ToggleGroupRoot
      :ref="setGroupRef"
      type="single"
      :roving-focus="true"
      :disabled="props.disabled"
      :model-value="props.modelValue"
      :aria-label="props.label"
      :data-ink-group="props.groupId"
      data-ink-pill=""
      :class="styles.group()"
      @update:model-value="handleUpdate"
    >
      <ToggleGroupItem
        v-for="option in props.options"
        :key="option.value"
        :value="option.value"
        :disabled="props.disabled || option.disabled"
        :data-active="option.value === props.modelValue ? 'true' : undefined"
        :class="styles.item()"
      >
        {{ option.label }}
      </ToggleGroupItem>
    </ToggleGroupRoot>
  </fieldset>
</template>
