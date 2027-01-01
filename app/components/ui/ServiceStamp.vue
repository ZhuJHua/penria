<script lang="ts">
import { cn, tv } from "./tv";

const serviceStampStyles = tv({
  slots: {
    root: "truncate",
    label: "min-w-0 truncate",
  },
});
</script>

<script setup lang="ts">
import type { FeedbackTone } from "~/stores/toast";
import type { UiClassValue } from "./field-utils";
import Stamp from "./Stamp.vue";

const props = withDefaults(
  defineProps<{
    tone?: FeedbackTone;
    showIcon?: boolean;
    class?: UiClassValue;
  }>(),
  {
    showIcon: true,
  },
);

const styles = serviceStampStyles();
</script>

<template>
  <Stamp
    :tone="props.tone"
    :show-icon="props.showIcon"
    density="compact"
    nowrap
    :class="cn(styles.root(), props.class)"
  >
    <span :class="styles.label()"><slot /></span>
  </Stamp>
</template>
