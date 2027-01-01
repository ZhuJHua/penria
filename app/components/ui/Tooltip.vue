<script lang="ts">
import { injectTooltipProviderContext, TooltipProvider } from "reka-ui";
import { defineComponent, h } from "vue";
import { cn, tv } from "./tv";

const tooltipVariants = tv({
  base: [
    "z-(--z-popover) inline-flex items-center max-w-[min(280px,calc(100vw-24px))] px-2 py-[5px]",
    "border border-control-edge rounded-panel bg-paper text-ink shadow-popover",
    "font-sans text-meta leading-[1.4] pointer-events-none",
    "origin-(--reka-tooltip-content-transform-origin)",
    "data-[side=top]:[--overlay-shift-y:4px] data-[side=top]:[--overlay-shift-x:0px]",
    "data-[side=bottom]:[--overlay-shift-y:-4px] data-[side=bottom]:[--overlay-shift-x:0px]",
    "data-[side=left]:[--overlay-shift-x:4px] data-[side=left]:[--overlay-shift-y:0px]",
    "data-[side=right]:[--overlay-shift-x:-4px] data-[side=right]:[--overlay-shift-y:0px]",
    "data-[state=delayed-open]:animate-overlay-in data-[state=instant-open]:animate-overlay-in",
    "data-[state=closed]:animate-overlay-out",
  ],
});

const TooltipProviderBoundary = defineComponent({
  name: "PenriaTooltipProviderBoundary",
  props: {
    delay: { type: Number, default: undefined },
  },
  setup(boundaryProps, { slots }) {
    if (injectTooltipProviderContext(null)) {
      return () => slots.default?.();
    }
    return () =>
      h(
        TooltipProvider,
        { delayDuration: boundaryProps.delay ?? 350, skipDelayDuration: 300 },
        slots,
      );
  },
});
</script>

<script setup lang="ts">
import { TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from "reka-ui";
import { computed, useSlots } from "vue";
import type { UiClassValue } from "./field-utils";
import Kbd from "./Kbd.vue";

const props = withDefaults(
  defineProps<{
    content?: string;
    shortcut?: string;
    ariaLabel?: string;
    decorative?: boolean;
    side?: "top" | "bottom" | "left" | "right";
    align?: "start" | "center" | "end";
    sideOffset?: number;
    delay?: number;
    disabled?: boolean;
    class?: UiClassValue;
  }>(),
  {
    side: "top",
    align: "center",
    sideOffset: 6,
    disabled: false,
  },
);

const slots = useSlots();

const hasContent = computed(() => Boolean(props.content || props.shortcut || slots.content));
const isDisabled = computed(() => props.disabled || !hasContent.value);
</script>

<template>
  <TooltipProviderBoundary :delay="props.delay">
    <TooltipRoot :delay-duration="props.delay" :disabled="isDisabled">
      <TooltipTrigger as-child>
        <slot />
      </TooltipTrigger>
      <TooltipPortal v-if="!isDisabled">
        <TooltipContent
          :side="props.side"
          :align="props.align"
          :side-offset="props.sideOffset"
          :collision-padding="8"
          :aria-label="props.ariaLabel"
          :aria-hidden="props.decorative ? 'true' : undefined"
          data-slot="tooltip-content"
          :class="cn(tooltipVariants(), props.class)"
        >
          <slot name="content">{{ props.content }}</slot>
          <Kbd v-if="props.shortcut" class="ms-1.5">{{ props.shortcut }}</Kbd>
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProviderBoundary>
</template>
