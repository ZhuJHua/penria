<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { Button, FeedbackNote, Surface } from "@penria/ui";
import { type Locale, t } from "#shared/i18n/admin";

defineProps<{
  locale: Locale;
  reviewProtection: boolean;
  actionBusy: boolean;
}>();

const emit = defineEmits<{
  reloadLatest: [];
  copyLocal: [];
  resolve: [];
}>();
</script>

<template>
  <Surface class="mb-5">
    <FeedbackNote tone="error" role="alert">
      {{ t(locale, reviewProtection ? "protectionConflict" : "editorConflict") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2">
      <Button :disabled="actionBusy" @click="emit('reloadLatest')">
        {{ t(locale, "editorConflictLoadServer") }}
      </Button>
      <Button :disabled="actionBusy" @click="emit('copyLocal')">
        <Copy :size="14" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "editorConflictCopyMine") }}
      </Button>
      <Button tone="error" :disabled="actionBusy" @click="emit('resolve')">
        {{ t(locale, reviewProtection ? "confirmProtection" : "editorConflictReplaceServer") }}
      </Button>
    </div>
  </Surface>
</template>
