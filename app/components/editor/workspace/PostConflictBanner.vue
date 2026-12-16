<script setup lang="ts">
import { Copy } from "lucide-vue-next";
import { type Locale, t } from "#shared/i18n";
import { Button, FeedbackNote } from "~/components/ui";
import { EDITOR_UI } from "../editor-helpers";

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
  <div :class="[EDITOR_UI.surfaceInset, 'grid gap-4 content-start mb-5']">
    <FeedbackNote tone="error" role="alert">
      {{ t(locale, reviewProtection ? "protectionConflict" : "editorConflict") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2">
      <Button :disabled="actionBusy" @click="emit('reloadLatest')">
        {{ t(locale, "editorConflictLoadServer") }}
      </Button>
      <Button :disabled="actionBusy" @click="emit('copyLocal')">
        <Copy :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "editorConflictCopyMine") }}
      </Button>
      <Button tone="error" :disabled="actionBusy" @click="emit('resolve')">
        {{ t(locale, reviewProtection ? "confirmProtection" : "editorConflictReplaceServer") }}
      </Button>
    </div>
  </div>
</template>
