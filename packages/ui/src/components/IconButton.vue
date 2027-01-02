<script lang="ts">
import { cn, tv, type VariantProps } from "../tv";

const PRESSED =
  "aria-[pressed=true]:border-hairline aria-[pressed=true]:bg-inset aria-[pressed=true]:text-ink";

export const iconButtonVariants = tv({
  base: [
    "relative inline-flex items-center justify-center gap-1.5 pointer-coarse:min-w-touch pointer-coarse:min-h-touch",
    "p-0 border border-transparent rounded-control bg-transparent cursor-pointer no-underline",
    "font-sans text-control font-ui-medium leading-[1.5] tracking-[0.02em] [&>svg]:size-4",
    "transition-[scale,color,background-color,border-color] duration-fast ease-ink",
    "hover:not-disabled:bg-inset motion-safe:active:not-disabled:scale-[0.985]",
    PRESSED,
    "disabled:text-metadata disabled:opacity-65 disabled:cursor-default",
  ],
  variants: {
    size: {
      default: "min-w-10 min-h-10 md:min-w-0 md:w-8 md:min-h-button",
      sm: "size-7 shrink-0 [&>svg]:size-3.5",
      xs: "size-6.5 shrink-0 [&>svg]:size-3.5",
      touch: "size-touch shrink-0",
    },
    tone: {
      default: "text-secondary hover:not-disabled:text-ink",
      muted: "text-metadata hover:not-disabled:text-ink",
      error: "text-danger hover:not-disabled:text-danger hover:not-disabled:bg-danger-bg",
    },
  },
  defaultVariants: {
    size: "default",
    tone: "default",
  },
});

export type IconButtonSize = NonNullable<VariantProps<typeof iconButtonVariants>["size"]>;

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
      touch: "min-w-touch min-h-touch",
    },
    tone: {
      default: "",
      muted: "text-metadata",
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
import { type AsTag, ToolbarButton } from "reka-ui";
import { type Component, computed, ref } from "vue";
import { controlHandle, resolveControlElement, type UiClassValue } from "../field";
import { injectToolbarContext } from "./Toolbar.vue";
import Tooltip from "./Tooltip.vue";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    label: string;
    /** A link component or tag, for icon links. */
    as?: AsTag | Component;
    /** "toolbar" keeps focus and selection where they are, for buttons that act on an editor. */
    variant?: "icon" | "toolbar";
    /** "touch" keeps the coarse-pointer size everywhere. */
    size?: IconButtonSize;
    tone?: "muted" | "error";
    pressed?: boolean;
    disabled?: boolean;
    tooltip?: boolean | string;
    shortcut?: string;
    class?: UiClassValue;
  }>(),
  {
    as: "button",
    variant: "icon",
    size: "default",
    pressed: undefined,
    tooltip: true,
  },
);

const buttonRef = ref<unknown>(null);
const inToolbar = injectToolbarContext(null);
const tag = computed(() => (inToolbar ? ToolbarButton : props.as));
const isNativeButton = computed(() => inToolbar || props.as === "button");

const buttonClass = computed(() => {
  const variants = props.variant === "toolbar" ? toolbarButtonVariants : iconButtonVariants;
  return cn(variants({ size: props.size, tone: props.tone }), props.class);
});

function handleMousedown(event: MouseEvent) {
  if (props.variant === "toolbar") event.preventDefault();
}

defineExpose(controlHandle(() => resolveControlElement<HTMLButtonElement>(buttonRef.value)));
</script>

<template>
  <Tooltip
    :content="typeof props.tooltip === 'string' ? props.tooltip : props.label"
    :shortcut="props.shortcut"
    :aria-label="props.shortcut"
    :decorative="!props.shortcut && typeof props.tooltip !== 'string'"
    :disabled="props.disabled || !props.tooltip"
  >
    <component
      :is="tag"
      ref="buttonRef"
      :type="isNativeButton ? 'button' : undefined"
      v-bind="$attrs"
      :aria-label="props.label"
      :aria-pressed="props.pressed"
      :data-tone="props.tone"
      :disabled="isNativeButton ? props.disabled : undefined"
      :class="buttonClass"
      @mousedown="handleMousedown"
    >
      <slot />
    </component>
  </Tooltip>
</template>
