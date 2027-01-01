<script lang="ts">
import { cn, tv } from "../tv";
import { buttonVariants } from "./Button.vue";

const PRESSED =
  "aria-[pressed=true]:border-hairline aria-[pressed=true]:bg-inset aria-[pressed=true]:text-ink";

const iconButtonVariants = tv({
  extend: buttonVariants,
  base: ["border border-transparent", PRESSED],
  variants: {
    size: {
      default: "",
      sm: "min-w-8 min-h-8 md:w-7 md:min-h-7 [&>svg]:size-3.5",
      xs: "min-w-6.5 min-h-6.5 p-1 [&>svg]:size-3.5",
    },
  },
  defaultVariants: {
    variant: "icon",
    size: "default",
    tone: "default",
  },
});

export const toolbarButtonVariants = tv({
  base: [
    "inline-flex flex-none items-center justify-center gap-1.5 px-2 pointer-coarse:min-w-touch pointer-coarse:min-h-touch",
    "border border-transparent rounded-control bg-paper text-ink font-sans text-control font-ui-medium leading-[1.55] [&>svg]:size-4",
    "transition-[scale,color,background-color,border-color] duration-fast ease-ink",
    "hover:not-disabled:bg-inset motion-safe:active:not-disabled:scale-[0.985]",
    PRESSED,
    "disabled:text-metadata disabled:bg-inset disabled:cursor-default",
  ],
  variants: {
    size: {
      default: "min-w-10 min-h-10 md:min-w-quiet md:min-h-button py-1.5",
      sm: "min-w-quiet min-h-quiet py-1",
      xs: "min-w-6.5 min-h-6.5 px-1.5 py-0.5 [&>svg]:size-3.5",
    },
    tone: {
      default: "",
      error: "text-danger hover:not-disabled:bg-danger-bg hover:not-disabled:text-danger",
    },
  },
  defaultVariants: {
    size: "default",
    tone: "default",
  },
});
</script>

<script setup lang="ts">
import { ToolbarButton } from "reka-ui";
import { computed, ref } from "vue";
import { controlHandle, resolveControlElement, type UiClassValue } from "../field";
import { injectToolbarContext } from "./Toolbar.vue";
import Tooltip from "./Tooltip.vue";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    label: string;
    /** "toolbar" keeps focus and selection where they are, for buttons that act on an editor. */
    variant?: "icon" | "toolbar";
    size?: "default" | "sm" | "xs";
    tone?: "error";
    pressed?: boolean;
    disabled?: boolean;
    tooltip?: boolean | string;
    shortcut?: string;
    class?: UiClassValue;
  }>(),
  {
    variant: "icon",
    size: "default",
    pressed: undefined,
    tooltip: true,
  },
);

const buttonRef = ref<unknown>(null);
const tag = injectToolbarContext(null) ? ToolbarButton : "button";

const tooltipText = computed(() => (props.tooltip === true ? props.label : props.tooltip || ""));
const repeatsLabel = computed(() => tooltipText.value.trim() === props.label.trim());
const isDecorative = computed(() => repeatsLabel.value && !props.shortcut);

const buttonClass = computed(() => {
  const variants = props.variant === "toolbar" ? toolbarButtonVariants : iconButtonVariants;
  return cn(variants({ size: props.size, tone: props.tone ?? "default" }), props.class);
});

function handleMousedown(event: MouseEvent) {
  if (props.variant === "toolbar") event.preventDefault();
}

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(buttonRef.value)));
</script>

<template>
  <Tooltip
    :content="tooltipText"
    :shortcut="props.shortcut"
    :aria-label="repeatsLabel ? props.shortcut : undefined"
    :decorative="isDecorative"
    :disabled="props.disabled || props.tooltip === false"
  >
    <component
      :is="tag"
      ref="buttonRef"
      type="button"
      v-bind="$attrs"
      :aria-label="props.label"
      :aria-pressed="props.pressed"
      :data-tone="props.tone"
      :disabled="props.disabled"
      :class="buttonClass"
      @mousedown="handleMousedown"
    >
      <slot />
    </component>
  </Tooltip>
</template>
