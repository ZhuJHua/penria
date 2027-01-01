<script lang="ts">
import { createContext } from "reka-ui";

/** Buttons inside a Toolbar share one tab stop and move with the arrow keys. */
export const [injectToolbarContext, provideToolbarContext] = createContext<true>("PenriaToolbar");
</script>

<script setup lang="ts">
import { ToolbarRoot } from "reka-ui";
import { type ComponentPublicInstance, ref } from "vue";
import { controlHandle, resolveControlElement } from "../field";

const props = defineProps<{
  label: string;
}>();

provideToolbarContext(true);

const rootRef = ref<ComponentPublicInstance | null>(null);
defineExpose(controlHandle(() => resolveControlElement(rootRef.value)));
</script>

<template>
  <ToolbarRoot ref="rootRef" loop :aria-label="props.label">
    <slot />
  </ToolbarRoot>
</template>
