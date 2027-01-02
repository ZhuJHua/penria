<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { Button, FeedbackNote, Icon } from "@penria/ui";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";

const props = defineProps<{
  message?: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{ retry: [] }>();

const { locale } = storeToRefs(useSiteStore());
</script>

<template>
  <div class="grid gap-4 content-start">
    <FeedbackNote tone="error" role="alert">
      {{ props.message || t(locale, "loadFailed") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <Button :disabled="props.disabled" @click="emit('retry')">
        <Icon :icon="RefreshCw" :size="14" />
        {{ t(locale, "retry") }}
      </Button>
      <slot />
    </div>
  </div>
</template>
