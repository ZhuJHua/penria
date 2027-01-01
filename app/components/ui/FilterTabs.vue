<script lang="ts">
import { cn, tv } from "./tv";

const filterTabsStyles = tv({
  slots: {
    fieldset: "border-0 m-0 p-0 min-w-0",
    group: "relative isolate group/ink flex flex-wrap items-center gap-2 min-w-0",
    item: [
      "inline-flex items-center justify-center gap-1.5 min-h-11 md:min-h-9 pointer-coarse:min-h-11 px-2.5 py-1",
      "border border-transparent rounded-control text-secondary text-control font-ui-medium tracking-[0.02em] wrap-anywhere no-underline",
      "transition-[scale,color,background-color,border-color] duration-160 ease-ink",
      "motion-safe:active:not-disabled:scale-[0.985]",
      "hover:not-disabled:bg-inset hover:not-disabled:text-ink hover:not-disabled:no-underline",
      "group-data-[ink-ready]/ink:hover:not-disabled:bg-transparent group-data-[ink-ready]/ink:hover:not-disabled:text-ink",
      "data-[state=on]:bg-inset data-[state=on]:border-hairline data-[state=on]:text-ink data-[state=on]:font-ui-semibold",
      "group-data-[ink-ready]/ink:data-[state=on]:bg-transparent group-data-[ink-ready]/ink:data-[state=on]:border-transparent",
      "disabled:text-metadata disabled:opacity-65 disabled:cursor-default",
    ],
  },
  variants: {
    bordered: {
      true: {
        group: "pb-4 border-b border-hairline transition-[border-color] duration-180 ease-out",
      },
      false: {},
    },
  },
  defaultVariants: {
    bordered: true,
  },
});
</script>

<script setup lang="ts" generic="T extends string">
import { type AcceptableValue, ToggleGroupItem, ToggleGroupRoot } from "reka-ui";
import { computed, ref } from "vue";
import { useInkIndicator } from "~/composables/useInkIndicator";
import { resolveControlElement, type UiClassValue } from "./field-utils";
import type { SegmentedOption } from "./SegmentedControl.vue";

const props = withDefaults(
  defineProps<{
    groupId: string;
    label: string;
    options: readonly SegmentedOption<T>[];
    modelValue: T;
    bordered?: boolean;
    class?: UiClassValue;
  }>(),
  {
    bordered: true,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

const groupRef = ref<HTMLElement | null>(null);
const styles = computed(() => filterTabsStyles({ bordered: props.bordered }));

useInkIndicator(
  groupRef,
  () => JSON.stringify([props.modelValue, ...props.options.map((o) => o.label)]),
  "underline",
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
      :model-value="props.modelValue"
      :aria-label="props.label"
      :data-ink-group="props.groupId"
      :class="styles.group()"
      @update:model-value="handleUpdate"
    >
      <ToggleGroupItem
        v-for="option in props.options"
        :key="option.value"
        :value="option.value"
        :disabled="option.disabled"
        :data-active="option.value === props.modelValue ? 'true' : undefined"
        :class="styles.item()"
      >
        {{ option.label }}
      </ToggleGroupItem>
    </ToggleGroupRoot>
  </fieldset>
</template>
