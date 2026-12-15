<script setup lang="ts">
import { useSlots } from "vue";

const props = defineProps<{
  legend?: string;
  description?: string;
}>();

const slots = useSlots();
</script>

<template>
  <fieldset class="form-group">
    <legend class="form-legend">
      <slot name="legend">{{ props.legend }}</slot>
    </legend>
    <p v-if="props.description || slots.description" class="meta">
      <slot name="description">{{ props.description }}</slot>
    </p>
    <slot />
  </fieldset>
</template>
