<script setup lang="ts">
import { ConfirmDialog } from "@penria/ui";
import { type Locale, t } from "#shared/i18n/admin";

defineProps<{
  active: string | null;
  leaveOpen: boolean;
  locale: Locale;
  busy: boolean;
}>();

const emit = defineEmits<{
  close: [];
  closeLeave: [];
  confirmReplace: [];
  confirmReload: [];
  confirmLeave: [];
}>();
</script>

<template>
  <ConfirmDialog
    :open="active === 'replace'"
    :title="t(locale, 'editorConflictReplaceTitle')"
    :message="t(locale, 'editorConflictReplaceConfirm')"
    :confirm-label="t(locale, 'editorConflictReplaceServer')"
    destructive
    :busy="busy"
    @close="emit('close')"
    @confirm="emit('confirmReplace')"
  />

  <ConfirmDialog
    :open="active === 'reload'"
    :title="t(locale, 'editorConflictLoadServer')"
    :message="t(locale, 'editorConfirmReload')"
    :confirm-label="t(locale, 'editorConflictLoadServer')"
    destructive
    :busy="busy"
    @close="emit('close')"
    @confirm="emit('confirmReload')"
  />

  <ConfirmDialog
    :open="leaveOpen"
    :title="t(locale, 'editorStatusUnsaved')"
    :message="t(locale, 'editorUnsavedLeave')"
    destructive
    @close="emit('closeLeave')"
    @confirm="emit('confirmLeave')"
  />
</template>
