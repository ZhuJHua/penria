<script setup lang="ts">
import { Button } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";

defineProps<{ locale: Locale }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="mx-auto min-w-0 max-w-(--stream) space-y-4" role="alert">
    <p>{{ t(locale, "loadFailed") }}</p>
    <Button @click="$emit('retry')">
      {{ t(locale, "retry") }}
    </Button>
  </div>
</template>
