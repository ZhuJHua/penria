<script setup lang="ts">
import { type Locale, t, tf } from "#shared/i18n/admin";
import { ConfirmDialog } from "~/components/ui";

export type PostConfirmKind = "replace" | "reload" | "discard" | "withdraw" | "delete";

withDefaults(
  defineProps<{
    active: PostConfirmKind | null;
    leaveOpen?: boolean;
    locale: Locale;
    title: string;
    isPublished: boolean;
    isScheduled: boolean;
    busy: boolean;
  }>(),
  {
    leaveOpen: false,
  },
);

const emit = defineEmits<{
  close: [];
  closeLeave: [];
  confirmReplace: [];
  confirmReload: [];
  confirmDiscard: [];
  confirmWithdraw: [];
  confirmDelete: [];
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
    :open="active === 'discard'"
    :title="t(locale, 'editorActionDiscard')"
    :message="
      t(locale, isPublished ? 'editorDiscardConfirmPublished' : 'editorDiscardConfirmDraft')
    "
    destructive
    :busy="busy"
    @close="emit('close')"
    @confirm="emit('confirmDiscard')"
  />

  <ConfirmDialog
    :open="active === 'withdraw'"
    :title="t(locale, isScheduled ? 'editorCancelSchedule' : 'editorActionWithdraw')"
    :message="
      isScheduled
        ? t(locale, 'adminArticleCancelScheduleConfirm')
        : tf(locale, 'adminArticleWithdrawConfirm', {
            title: title.trim() || t(locale, 'untitled'),
          })
    "
    :busy="busy"
    @close="emit('close')"
    @confirm="emit('confirmWithdraw')"
  />

  <ConfirmDialog
    :open="active === 'delete'"
    :title="t(locale, 'editorActionDelete')"
    :message="
      tf(locale, 'editorDeleteConfirm', {
        title: title.trim() || t(locale, 'untitled'),
      })
    "
    destructive
    :busy="busy"
    @close="emit('close')"
    @confirm="emit('confirmDelete')"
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
