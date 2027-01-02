<script lang="ts">
import { cn, tv } from "../tv";
import { buttonVariants, type IconButtonSize } from "./Button.vue";

const PRESSED =
  "aria-[pressed=true]:border-hairline aria-[pressed=true]:bg-inset aria-[pressed=true]:text-ink";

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
    /** "touch" keeps the coarse-pointer size everywhere. */
    size?: IconButtonSize;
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

const buttonClass = computed(() => {
  const tone = props.tone ?? "default";
  return cn(
    props.variant === "toolbar"
      ? toolbarButtonVariants({ size: props.size, tone })
      : buttonVariants({
          variant: "icon",
          iconSize: props.size,
          tone,
          class: ["border border-transparent", PRESSED],
        }),
    props.class,
  );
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
