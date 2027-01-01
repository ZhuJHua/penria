<script setup lang="ts">
import { ConfirmDialog } from "@penria/ui";
import { type Locale, t, tf } from "#shared/i18n/admin";
import ConflictConfirmDialogs from "./ConflictConfirmDialogs.vue";

export type PostConfirmKind = "replace" | "reload" | "discard" | "withdraw" | "delete";

defineProps<{
  active: PostConfirmKind | null;
  leaveOpen: boolean;
  locale: Locale;
  title: string;
  isPublished: boolean;
  isScheduled: boolean;
  busy: boolean;
}>();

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
  <ConflictConfirmDialogs
    :active="active"
    :leave-open="leaveOpen"
    :locale="locale"
    :busy="busy"
    @close="emit('close')"
    @close-leave="emit('closeLeave')"
    @confirm-replace="emit('confirmReplace')"
    @confirm-reload="emit('confirmReload')"
    @confirm-leave="emit('confirmLeave')"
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
</template>
