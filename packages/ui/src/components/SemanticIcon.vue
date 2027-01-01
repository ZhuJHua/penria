<script setup lang="ts">
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "@lucide/vue";
import { type Component, computed } from "vue";
import type { FeedbackTone } from "../config";
import type { UiClassValue } from "../field";
import Icon from "./Icon.vue";

const TONE_ICONS: Record<FeedbackTone, Component> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

const props = defineProps<{
  tone: FeedbackTone;
  class?: UiClassValue;
}>();

const iconComponent = computed(() => TONE_ICONS[props.tone]);
</script>

<template>
  <Icon :icon="iconComponent" :class="props.class" />
</template>
