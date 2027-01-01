<script lang="ts">
import { cn, tv } from "./tv";

const editorToolButtonVariants = tv({
  base: [
    "inline-flex items-center justify-center gap-1 min-w-8 min-h-8 pointer-coarse:min-w-11 pointer-coarse:min-h-11 px-1.5",
    "border border-transparent rounded-control bg-transparent font-sans text-meta font-ui-medium leading-none text-secondary [&>svg]:size-4",
    "transition-[color,background-color,border-color] duration-160 ease-ink",
    "hover:not-disabled:bg-inset hover:not-disabled:text-ink",
    "aria-[pressed=true]:bg-inset aria-[pressed=true]:text-ink aria-[pressed=true]:border-hairline",
    "disabled:text-metadata disabled:opacity-50 disabled:cursor-default",
  ],
  variants: {
    tone: {
      default: "",
      error: "text-danger hover:not-disabled:bg-danger-bg hover:not-disabled:text-danger",
    },
  },
  defaultVariants: {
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
    pressed?: boolean;
    disabled?: boolean;
    tone?: "error";
    type?: "button" | "submit" | "reset";
    tooltip?: boolean | string;
    shortcut?: string;
    tooltipSide?: "top" | "bottom" | "left" | "right";
    class?: UiClassValue;
  }>(),
  {
    pressed: undefined,
    disabled: false,
    type: "button",
    tooltip: true,
    tooltipSide: "top",
  },
);

const attrs = useAttrs();
const buttonRef = ref<HTMLButtonElement | null>(null);

const hasTooltip = computed(() => props.tooltip !== false);
const resolvedTooltipText = computed(() =>
  typeof props.tooltip === "string" ? props.tooltip : props.label,
);
const isSameAsLabel = computed(() => resolvedTooltipText.value.trim() === props.label.trim());
const isRedundantTooltip = computed(() => isSameAsLabel.value && !props.shortcut);
const tooltipAriaLabel = computed(() =>
  isSameAsLabel.value && props.shortcut ? props.shortcut : undefined,
);

const buttonClass = computed(() =>
  cn(editorToolButtonVariants({ tone: props.tone ?? "default" }), props.class),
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
      :data-active="props.pressed ? 'true' : undefined"
      :data-tone="props.tone"
      :disabled="props.disabled"
      :class="buttonClass"
      @mousedown.prevent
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
    :data-active="props.pressed ? 'true' : undefined"
    :data-tone="props.tone"
    :disabled="props.disabled"
    :class="buttonClass"
    @mousedown.prevent
  >
    <slot />
  </button>
</template>
