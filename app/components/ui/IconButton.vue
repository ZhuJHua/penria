<script lang="ts">
import { buttonVariants } from "./Button.vue";
import { cn, tv } from "./tv";

const iconButtonVariants = tv({
  extend: buttonVariants,
  base: [
    "border border-transparent",
    "aria-[pressed=true]:border-hairline aria-[pressed=true]:bg-inset aria-[pressed=true]:text-ink",
  ],
  variants: {
    size: {
      default: "",
      sm: "min-w-8 min-h-8 md:w-7 md:min-h-7 [&>svg]:size-3.5",
    },
  },
  defaultVariants: {
    variant: "icon",
    size: "default",
    tone: "default",
  },
});
</script>

<script setup lang="ts">
import { computed, ref, useAttrs } from "vue";
import type { ControlHandle, UiClassValue } from "./field-utils";
import Tooltip from "./Tooltip.vue";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    label: string;
    size?: "default" | "sm";
    tone?: "error";
    pressed?: boolean;
    disabled?: boolean;
    type?: "button" | "submit" | "reset";
    tooltip?: boolean | string;
    shortcut?: string;
    tooltipSide?: "top" | "bottom" | "left" | "right";
    class?: UiClassValue;
  }>(),
  {
    size: "default",
    type: "button",
    tooltip: true,
    tooltipSide: "top",
  },
);

const attrs = useAttrs();
const buttonRef = ref<HTMLButtonElement | null>(null);

const resolvedTooltipText = computed<string | undefined>(() => {
  if (props.tooltip === false) return undefined;
  if (typeof props.tooltip === "string") return props.tooltip || undefined;
  return props.label || undefined;
});
const hasTooltip = computed(() => Boolean(resolvedTooltipText.value || props.shortcut));
const isSameAsLabel = computed(
  () => (resolvedTooltipText.value?.trim() ?? "") === props.label.trim(),
);
const isRedundantTooltip = computed(() => isSameAsLabel.value && !props.shortcut);
const tooltipAriaLabel = computed(() =>
  isSameAsLabel.value && props.shortcut ? props.shortcut : undefined,
);

const buttonClass = computed(() =>
  cn(
    iconButtonVariants({
      variant: "icon",
      size: props.size,
      tone: props.tone ?? "default",
    }),
    props.class,
  ),
);

defineExpose<ControlHandle<HTMLButtonElement>>({
  get element() {
    return buttonRef.value;
  },
  focus(options?: FocusOptions) {
    buttonRef.value?.focus(options);
  },
  blur() {
    buttonRef.value?.blur();
  },
});
</script>

<template>
  <Tooltip
    v-if="hasTooltip"
    :content="resolvedTooltipText"
    :shortcut="props.shortcut"
    :aria-label="tooltipAriaLabel"
    :decorative="isRedundantTooltip"
    :side="props.tooltipSide"
    :disabled="props.disabled"
  >
    <button
      ref="buttonRef"
      v-bind="isRedundantTooltip ? { ...attrs, 'aria-describedby': undefined } : attrs"
      :type="props.type"
      :aria-label="props.label"
      :aria-pressed="props.pressed"
      :data-tone="props.tone"
      :data-pressed="props.pressed ? 'true' : undefined"
      :disabled="props.disabled"
      :class="buttonClass"
    >
      <slot />
    </button>
  </Tooltip>
  <button
    v-else
    ref="buttonRef"
    v-bind="attrs"
    :type="props.type"
    :aria-label="props.label"
    :aria-pressed="props.pressed"
    :data-tone="props.tone"
    :data-pressed="props.pressed ? 'true' : undefined"
    :disabled="props.disabled"
    :class="buttonClass"
  >
    <slot />
  </button>
</template>
