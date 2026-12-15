<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";

defineProps<{ locale: Locale }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="stream" role="alert">
    <p>{{ t(locale, "loadFailed") }}</p>
    <button type="button" class="button" @click="$emit('retry')">{{ t(locale, "retry") }}</button>
  </div>
</template>
