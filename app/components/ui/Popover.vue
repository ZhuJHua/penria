<script lang="ts">
import { cn, overlayPanelVariants, tv } from "./tv";

const popoverStyles = tv({
  extend: overlayPanelVariants,
  base: "p-3 max-w-[min(360px,calc(100vw-24px))]",
});
</script>

<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref } from "vue";
import type { UiClassValue } from "./field-utils";

const props = withDefaults(
  defineProps<{
    open?: boolean;
    defaultOpen?: boolean;
    modal?: boolean;
    side?: "top" | "bottom" | "left" | "right";
    align?: "start" | "center" | "end";
    sideOffset?: number;
    collisionPadding?: number;
    class?: UiClassValue;
  }>(),
  {
    open: undefined,
    defaultOpen: false,
    modal: false,
    side: "bottom",
    align: "center",
    sideOffset: 6,
    collisionPadding: 8,
  },
);

const emit = defineEmits<{
  "update:open": [value: boolean];
}>();

defineSlots<{
  trigger: () => unknown;
  default: (props: { close: () => void }) => unknown;
}>();

const internalOpen = ref(props.defaultOpen);
const isOpen = computed({
  get: () => (props.open !== undefined ? props.open : internalOpen.value),
  set: (value: boolean) => {
    internalOpen.value = value;
    emit("update:open", value);
  },
});

function close() {
  isOpen.value = false;
}
</script>

<template>
  <PopoverRoot v-model:open="isOpen" :modal="props.modal">
    <PopoverTrigger as-child>
      <slot name="trigger" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :side="props.side"
        :align="props.align"
        :side-offset="props.sideOffset"
        :collision-padding="props.collisionPadding"
        data-popover-content=""
        :class="cn(popoverStyles(), props.class)"
      >
        <slot :close="close" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
