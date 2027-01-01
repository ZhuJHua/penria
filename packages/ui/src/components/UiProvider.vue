<script setup lang="ts">
import { setLucideProps } from "@lucide/vue";
import { ConfigProvider, TooltipProvider } from "reka-ui";
import { useId } from "vue";
import { provideUiConfig, type UiLabels } from "../config";
import { ICON_STROKE_WIDTH } from "../field";

const props = defineProps<{
  locale: string;
  labels?: Partial<UiLabels>;
  /** Defers indicator measurement, for hosts that animate page changes. */
  scheduleMeasure?: (task: () => void) => void;
}>();

setLucideProps({ strokeWidth: ICON_STROKE_WIDTH });
provideUiConfig({
  labels: () => props.labels ?? {},
  scheduleMeasure: (task) => (props.scheduleMeasure ? props.scheduleMeasure(task) : task()),
});

const createId = () => useId();
</script>

<template>
  <ConfigProvider :use-id="createId" :locale="props.locale" dir="ltr" :scroll-body="false">
    <TooltipProvider :delay-duration="350" :skip-delay-duration="300">
      <slot />
    </TooltipProvider>
  </ConfigProvider>
</template>
