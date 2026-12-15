<script setup lang="ts">
import { computed } from "vue";
import { encodeQrMatrix } from "./qr-matrix";

const props = defineProps<{
  value: string;
  label: string;
}>();

const svgData = computed(() => {
  const encoded = encodeQrMatrix(props.value);
  if (!encoded) return null;
  const { size, modules } = encoded;
  const quiet = 4;
  const total = size + quiet * 2;
  const paths: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return { total, path: paths.join("") };
});
</script>

<template>
  <div v-if="svgData" class="qr-box">
    <svg
      role="img"
      :aria-label="props.label"
      :viewBox="`0 0 ${svgData.total} ${svgData.total}`"
      width="152"
      height="152"
      shape-rendering="crispEdges"
    >
      <title>{{ props.label }}</title>
      <rect :width="svgData.total" :height="svgData.total" fill="#ffffff" />
      <path :d="svgData.path" fill="#191917" />
    </svg>
  </div>
</template>
