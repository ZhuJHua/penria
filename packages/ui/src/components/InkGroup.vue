<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useUiConfig } from "../config";
import type { UiClassValue } from "../field";
import { placeAt, springTo } from "../motion";
import { cn } from "../tv";

const props = withDefaults(
  defineProps<{
    as?: "div" | "nav";
    mode?: "underline" | "fill" | "rail";
    activeKey?: string | number | null;
    scrollable?: boolean;
    class?: UiClassValue;
  }>(),
  { as: "div", mode: "underline" },
);

const { scheduleMeasure } = useUiConfig();
const groupRef = ref<HTMLElement | null>(null);
const markerRef = ref<HTMLElement | null>(null);
const placement = ref("");

defineExpose({ element: groupRef });

interface InkRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function measureWithin(node: Element, group: HTMLElement): InkRect {
  if (node instanceof HTMLElement) {
    let x = node.offsetLeft;
    let y = node.offsetTop;
    let parent = node.offsetParent;
    while (parent instanceof HTMLElement && parent !== group) {
      x += parent.offsetLeft + parent.clientLeft - parent.scrollLeft;
      y += parent.offsetTop + parent.clientTop - parent.scrollTop;
      parent = parent.offsetParent;
    }
    if (parent === group) {
      return { x, y, w: node.offsetWidth, h: node.offsetHeight };
    }
  }
  const rect = node.getBoundingClientRect();
  const frame = group.getBoundingClientRect();
  return {
    x: rect.left - frame.left - group.clientLeft + group.scrollLeft,
    y: rect.top - frame.top - group.clientTop + group.scrollTop,
    w: rect.width,
    h: rect.height,
  };
}

function toTransform({ x, y, w, h }: InkRect): string {
  return `translate3d(${x}px, ${y}px, 0) scale(${w}, ${h})`;
}

function selectedItem(group: HTMLElement) {
  return group.querySelector(
    props.mode === "rail"
      ? "[aria-current]"
      : ':scope > [aria-current], :scope > [data-state="on"]',
  );
}

function sync(animate: boolean) {
  const group = groupRef.value;
  const marker = markerRef.value;
  if (!group || !marker) return;

  const selected = selectedItem(group);
  const rect = selected && measureWithin(selected, group);
  if (!rect?.w || !rect.h) {
    placement.value = "";
    return;
  }

  const target =
    props.mode === "fill"
      ? rect
      : props.mode === "rail"
        ? { x: 0, y: rect.y, w: 1.5, h: rect.h }
        : { x: rect.x, y: rect.y + rect.h - 1, w: rect.w, h: 1 };

  const transform = toTransform(target);
  if (placement.value === transform) return;
  if (animate && placement.value) springTo(marker, transform);
  else placeAt(marker, transform);
  placement.value = transform;
}

function onResize() {
  scheduleMeasure(() => sync(false));
}

watch(
  [groupRef, () => props.activeKey, () => props.mode],
  ([group], [previous], onCleanup) => {
    if (!group) return;
    if (group !== previous) placement.value = "";
    const observer = new ResizeObserver(onResize);
    observer.observe(group);
    for (const child of group.children) {
      if (!child.classList.contains("ink-track")) observer.observe(child);
    }
    const selected = selectedItem(group);
    if (selected) observer.observe(selected);
    scheduleMeasure(() => sync(true));
    onCleanup(() => observer.disconnect());
  },
  { flush: "post" },
);

onMounted(() => {
  window.addEventListener("resize", onResize);
  void document.fonts?.ready.then(onResize);
});
onUnmounted(() => window.removeEventListener("resize", onResize));
</script>

<template>
  <component
    :is="props.as"
    ref="groupRef"
    :class="cn('relative isolate', props.class)"
    data-ink-group=""
    :data-ink-ready="placement ? '' : undefined"
    :data-ink-scrollable="props.scrollable ? '' : undefined"
    :data-ink-pill="props.mode === 'fill' ? '' : undefined"
  >
    <slot />
    <span class="ink-track" aria-hidden="true">
      <span v-show="placement" ref="markerRef" class="ink-marker" />
    </span>
  </component>
</template>
