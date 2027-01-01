<script lang="ts">
import { cn, tv } from "../tv";

export interface RadioOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

const radioGroupStyles = tv({
  slots: {
    root: "",
    option: "flex items-start cursor-pointer data-[disabled]:cursor-default",
    item: [
      "inline-grid place-items-center shrink-0 size-[18px] rounded-full border border-control-edge bg-paper",
      "transition-colors duration-fast data-[state=checked]:border-ink disabled:border-hairline disabled:bg-inset",
    ],
    indicator: "block size-2.5 rounded-full bg-ink",
    body: "min-w-0 flex-1",
    title: "block",
    description: "block text-meta leading-[1.55] text-metadata",
  },
  variants: {
    variant: {
      card: {
        option: [
          "gap-3 p-3 border border-hairline rounded-card bg-paper",
          "transition-[border-color,background-color] duration-fast ease-ink",
          "not-data-[disabled]:hover:border-control-edge",
          "data-[state=checked]:border-ink not-data-[disabled]:data-[state=checked]:hover:border-ink data-[state=checked]:bg-inset/50",
          "data-[disabled]:opacity-60",
        ],
        item: "mt-0.5",
        title: "text-control leading-[1.45] font-ui-medium text-ink",
        description: "mt-0.5",
      },
      inline: {
        option: "gap-2.5 select-none data-[disabled]:text-metadata",
        item: "mt-[3px] hover:not-disabled:border-secondary",
        title: "text-interface leading-[1.5]",
      },
    },
    orientation: {
      horizontal: {},
      vertical: {},
    },
    invalid: {
      true: {
        item: "border-danger-accent data-[state=checked]:border-danger-accent",
      },
    },
  },
  compoundVariants: [
    {
      variant: "card",
      invalid: true,
      class: { option: "border-danger-accent data-[state=checked]:border-danger-accent" },
    },
    {
      variant: "card",
      orientation: "horizontal",
      class: { root: "grid grid-cols-1 sm:grid-cols-2 gap-2.5" },
    },
    {
      variant: "card",
      orientation: "vertical",
      class: { root: "grid gap-2" },
    },
    {
      variant: "inline",
      orientation: "horizontal",
      class: { root: "flex flex-wrap items-center gap-x-5 gap-y-2" },
    },
    {
      variant: "inline",
      orientation: "vertical",
      class: { root: "grid gap-2.5" },
    },
  ],
  defaultVariants: {
    variant: "inline",
    orientation: "vertical",
  },
});
</script>

<script setup lang="ts" generic="T extends string = string">
import { type AcceptableValue, RadioGroupIndicator, RadioGroupItem, RadioGroupRoot } from "reka-ui";
import { computed, useId } from "vue";
import { type FieldControlProps, type UiClassValue, useFieldControl } from "../field";

const baseId = useId();

const props = withDefaults(
  defineProps<
    Omit<FieldControlProps, "id"> & {
      modelValue: T;
      options: readonly RadioOption<T>[];
      variant?: "inline" | "card";
      orientation?: "horizontal" | "vertical";
      class?: UiClassValue;
    }
  >(),
  {
    variant: "inline",
    orientation: "vertical",
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

defineSlots<{
  option?: (props: { option: RadioOption<T> }) => unknown;
}>();

const field = useFieldControl(props);
const styles = computed(() =>
  radioGroupStyles({
    variant: props.variant,
    orientation: props.orientation,
    invalid: field.invalid,
  }),
);

function handleUpdate(value: AcceptableValue) {
  emit("update:modelValue", value as T);
}
</script>

<template>
  <RadioGroupRoot
    :model-value="props.modelValue"
    :name="props.name"
    :orientation="props.orientation"
    :disabled="field.disabled"
    :required="field.required"
    :aria-invalid="field.invalid ? 'true' : undefined"
    :aria-describedby="field.describedBy"
    :aria-labelledby="field.labelId"
    :class="cn(styles.root(), props.class)"
    @update:model-value="handleUpdate"
  >
    <label
      v-for="(option, index) in props.options"
      :key="option.value"
      :for="`${baseId}-${index}`"
      :data-state="props.modelValue === option.value ? 'checked' : 'unchecked'"
      :data-disabled="field.disabled || option.disabled ? '' : undefined"
      :class="styles.option()"
    >
      <RadioGroupItem
        :id="`${baseId}-${index}`"
        :value="option.value"
        :disabled="field.disabled || option.disabled"
        :class="styles.item()"
      >
        <RadioGroupIndicator :class="styles.indicator()" />
      </RadioGroupItem>
      <span :class="styles.body()">
        <slot name="option" :option="option">
          <span :class="styles.title()">{{ option.label }}</span>
          <span v-if="option.description" :class="styles.description()">
            {{ option.description }}
          </span>
        </slot>
      </span>
    </label>
  </RadioGroupRoot>
</template>
