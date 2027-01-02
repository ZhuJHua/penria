<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useUiConfig } from "../config";
import type { UiClassValue } from "../field";
import { placeAt, springTo } from "../motion";
import { cn } from "../tv";

const props = withDefaults(
  defineProps<{
    as?: "div" | "nav";
    mode?: "underline" | "fill" | "rail";
    scrollable?: boolean;
    class?: UiClassValue;
  }>(),
  { as: "div", mode: "underline" },
);

const { scheduleMeasure } = useUiConfig();
const groupRef = ref<HTMLElement | null>(null);
const markerRef = ref<HTMLElement | null>(null);
const ready = ref(false);
let placement = "";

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
    placement = "";
    ready.value = false;
    return;
  }

  const target =
    props.mode === "fill"
      ? rect
      : props.mode === "rail"
        ? { x: 0, y: rect.y, w: 1.5, h: rect.h }
        : { x: rect.x, y: rect.y + rect.h - 1, w: rect.w, h: 1 };

  const transform = toTransform(target);
  if (placement === transform) return;
  if (animate && placement) springTo(marker, transform);
  else placeAt(marker, transform);
  placement = transform;
  ready.value = true;
}

function onResize() {
  scheduleMeasure(() => sync(false));
}

let sizes: ResizeObserver;
let selection: MutationObserver;

function observeSizes() {
  const group = groupRef.value!;
  sizes.disconnect();
  for (const element of [group, ...group.children]) sizes.observe(element);
}

onMounted(() => {
  sizes = new ResizeObserver(onResize);
  selection = new MutationObserver((records) => {
    if (records.some((record) => record.type === "childList")) observeSizes();
    scheduleMeasure(() => sync(true));
  });
  observeSizes();
  selection.observe(groupRef.value!, {
    subtree: true,
    childList: true,
    attributeFilter: ["aria-current", "data-state"],
  });
  window.addEventListener("resize", onResize);
  void document.fonts?.ready.then(onResize);
});

onUnmounted(() => {
  sizes.disconnect();
  selection.disconnect();
  window.removeEventListener("resize", onResize);
});
</script>

<template>
  <component
    :is="props.as"
    ref="groupRef"
    :class="cn('relative isolate', props.class)"
    data-ink-group=""
    :data-ink-ready="ready ? '' : undefined"
    :data-ink-scrollable="props.scrollable ? '' : undefined"
    :data-ink-pill="props.mode === 'fill' ? '' : undefined"
  >
    <slot />
    <span class="ink-track" aria-hidden="true">
      <span v-show="ready" ref="markerRef" class="ink-marker" />
    </span>
  </component>
</template>
