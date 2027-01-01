<script lang="ts">
import { cn, tv } from "./tv";

export interface RadioOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

const radioGroupStyles = tv({
  slots: {
    root: "",
    cardLabel: [
      "flex items-start gap-3 p-3 border border-hairline rounded-card bg-paper cursor-pointer",
      "transition-[border-color,background-color] duration-160 ease-ink",
      "not-data-[disabled]:hover:border-control-edge",
      "data-[state=checked]:border-ink not-data-[disabled]:data-[state=checked]:hover:border-ink data-[state=checked]:bg-inset/50",
      "data-[disabled]:cursor-default data-[disabled]:opacity-60",
    ],
    inlineLabel:
      "flex items-start gap-2.5 cursor-pointer select-none data-[disabled]:cursor-default data-[disabled]:text-metadata",
    item: [
      "inline-grid place-items-center shrink-0 size-[18px] rounded-full border border-control-edge bg-paper",
      "transition-colors duration-160 data-[state=checked]:border-ink disabled:border-hairline disabled:bg-inset",
    ],
    indicator: "block size-2.5 rounded-full bg-ink",
    cardBody: "min-w-0 flex-1",
    cardTitle: "text-control leading-[1.45] font-ui-medium text-ink",
    cardDescription: "mt-0.5 text-meta leading-[1.55] text-metadata",
    inlineBody: "min-w-0",
    inlineTitle: "block text-interface leading-[1.5]",
    inlineDescription: "block text-meta leading-[1.5] text-metadata",
  },
  variants: {
    variant: {
      card: {
        item: "mt-0.5",
      },
      inline: {
        item: "mt-[3px] hover:not-disabled:border-secondary",
      },
    },
    orientation: {
      horizontal: {},
      vertical: {},
    },
    invalid: {
      true: {
        cardLabel: "border-danger-accent data-[state=checked]:border-danger-accent",
        item: "border-danger-accent data-[state=checked]:border-danger-accent",
      },
    },
  },
  compoundVariants: [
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
import {
  type AcceptableValue,
  injectFieldRootContext,
  RadioGroupIndicator,
  RadioGroupItem,
  RadioGroupRoot,
} from "reka-ui";
import { computed, useId } from "vue";
import { mergeAriaIds, type UiClassValue } from "./field-utils";

const baseId = useId();

const props = withDefaults(
  defineProps<{
    modelValue: T;
    options: readonly RadioOption<T>[];
    name?: string;
    variant?: "inline" | "card";
    orientation?: "horizontal" | "vertical";
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    ariaLabel?: string;
    ariaLabelledby?: string;
    class?: UiClassValue;
  }>(),
  {
    variant: "inline",
    orientation: "vertical",
    disabled: false,
    invalid: undefined,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: T];
}>();

defineSlots<{
  option?: (props: { option: RadioOption<T>; checked: boolean; disabled: boolean }) => unknown;
}>();

const fieldContext = injectFieldRootContext(null);

const isDisabled = computed(() => Boolean(props.disabled || fieldContext?.disabled.value));
const isRequired = computed(() => Boolean(props.required || fieldContext?.required.value));
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);
const resolvedName = computed(() => props.name ?? fieldContext?.name.value);
const resolvedDescribedBy = computed(() =>
  mergeAriaIds(props.describedBy, fieldContext?.describedBy.value),
);
const resolvedLabelledBy = computed(() =>
  mergeAriaIds(props.ariaLabelledby, fieldContext?.labelId.value),
);

const styles = computed(() =>
  radioGroupStyles({
    variant: props.variant,
    orientation: props.orientation,
    invalid: isInvalid.value,
  }),
);

function handleUpdate(value: AcceptableValue) {
  if (typeof value === "string") {
    emit("update:modelValue", value as T);
  }
}
</script>

<template>
  <RadioGroupRoot
    :model-value="props.modelValue"
    :name="resolvedName"
    :orientation="props.orientation"
    :disabled="isDisabled"
    :required="isRequired"
    :aria-invalid="isInvalid ? 'true' : undefined"
    :aria-describedby="resolvedDescribedBy"
    :aria-label="props.ariaLabel"
    :aria-labelledby="resolvedLabelledBy"
    :data-invalid="isInvalid ? '' : undefined"
    :class="cn(styles.root(), props.class)"
    @update:model-value="handleUpdate"
  >
    <template v-for="(option, index) in props.options" :key="option.value">
      <label
        v-if="props.variant === 'card'"
        :for="`${baseId}-${index}`"
        :data-state="props.modelValue === option.value ? 'checked' : 'unchecked'"
        :data-disabled="isDisabled || option.disabled ? '' : undefined"
        :class="styles.cardLabel()"
      >
        <RadioGroupItem
          :id="`${baseId}-${index}`"
          :value="option.value"
          :disabled="isDisabled || option.disabled"
          :class="styles.item()"
        >
          <RadioGroupIndicator :class="styles.indicator()" />
        </RadioGroupItem>
        <div :class="styles.cardBody()">
          <slot
            name="option"
            :option="option"
            :checked="props.modelValue === option.value"
            :disabled="Boolean(isDisabled || option.disabled)"
          >
            <div :class="styles.cardTitle()">{{ option.label }}</div>
            <p v-if="option.description" :class="styles.cardDescription()">
              {{ option.description }}
            </p>
          </slot>
        </div>
      </label>

      <label
        v-else
        :for="`${baseId}-${index}`"
        :data-disabled="isDisabled || option.disabled ? '' : undefined"
        :class="styles.inlineLabel()"
      >
        <RadioGroupItem
          :id="`${baseId}-${index}`"
          :value="option.value"
          :disabled="isDisabled || option.disabled"
          :class="styles.item()"
        >
          <RadioGroupIndicator :class="styles.indicator()" />
        </RadioGroupItem>
        <span :class="styles.inlineBody()">
          <slot
            name="option"
            :option="option"
            :checked="props.modelValue === option.value"
            :disabled="Boolean(isDisabled || option.disabled)"
          >
            <span :class="styles.inlineTitle()">{{ option.label }}</span>
            <span v-if="option.description" :class="styles.inlineDescription()">
              {{ option.description }}
            </span>
          </slot>
        </span>
      </label>
    </template>
  </RadioGroupRoot>
</template>
