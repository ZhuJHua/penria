<script setup lang="ts">
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "@lucide/vue";
import { type Component, computed } from "vue";
import type { FeedbackTone } from "~/stores/toast";
import type { UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";

const TONE_ICONS: Record<FeedbackTone, Component> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

const props = defineProps<{
  tone: FeedbackTone;
  size?: number;
  class?: UiClassValue;
}>();

const iconComponent = computed(() => TONE_ICONS[props.tone]);
</script>

<template>
  <Icon :icon="iconComponent" :size="props.size" :class="props.class" />
</template>
