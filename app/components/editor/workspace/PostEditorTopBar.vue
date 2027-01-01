<script setup lang="ts">
import {
  ArrowLeft,
  CalendarX2,
  ExternalLink,
  Eye,
  FileCode2,
  History,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from "@lucide/vue";
import { ActionMenu, type ActionMenuEntry, Button, type FeedbackTone, Stamp } from "@penria/ui";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import LinkButton from "~/components/app/LinkButton.vue";
import type { SavePhase } from "./usePostDraft";

const props = defineProps<{
  locale: Locale;
  statusText: string;
  statusTone?: FeedbackTone;
  saveLabel: string;
  saveTone?: FeedbackTone;
  savePhase: SavePhase;
  dirty: boolean;
  conflict: boolean;
  actionBusy: boolean;
  publishLabel: string;
  liveSlug: string | null;
  isScheduled: boolean;
  isPublished: boolean;
  canDiscard: boolean;
  hasPost: boolean;
}>();

const emit = defineEmits<{
  save: [];
  openSettings: [];
  openMarkdown: [];
  openPreview: [];
  openHistory: [];
  openPublish: [];
  requestWithdraw: [];
  requestDiscard: [];
  requestDelete: [];
}>();

const moreMenuItems = computed<ActionMenuEntry[]>(() => {
  const items: ActionMenuEntry[] = [];
  if (props.liveSlug) {
    items.push({
      id: "view-published",
      label: t(props.locale, "editorViewPublished"),
      icon: ExternalLink,
      href: `/posts/${encodeURIComponent(props.liveSlug)}`,
      target: "_blank",
      rel: "noopener noreferrer",
    });
  }
  if (props.isScheduled) {
    items.push({
      id: "cancel-schedule",
      label: t(props.locale, "editorCancelSchedule"),
      icon: CalendarX2,
      disabled: props.actionBusy || props.conflict,
      onSelect: () => emit("requestWithdraw"),
    });
  } else if (props.isPublished) {
    items.push({
      id: "withdraw",
      label: t(props.locale, "editorActionWithdraw"),
      icon: Undo2,
      disabled: props.actionBusy || props.conflict,
      onSelect: () => emit("requestWithdraw"),
    });
  }
  if (props.canDiscard) {
    items.push({
      id: "discard",
      label: t(props.locale, "editorActionDiscard"),
      icon: RotateCcw,
      disabled: props.actionBusy,
      onSelect: () => emit("requestDiscard"),
    });
  }
  if (props.hasPost) {
    if (items.length > 0) {
      items.push({ id: "delete-separator", type: "separator" });
    }
    items.push({
      id: "delete",
      label: t(props.locale, "editorActionDelete"),
      icon: Trash2,
      tone: "error",
      disabled: props.actionBusy,
      onSelect: () => emit("requestDelete"),
    });
  }
  return items;
});
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 mb-2">
    <div class="flex flex-wrap items-center gap-2">
      <LinkButton variant="quiet" href="/admin">
        <ArrowLeft :size="15" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "navArticles") }}
      </LinkButton>
      <Stamp :tone="statusTone" :show-icon="false">
        {{ statusText }}
      </Stamp>
      <span
        v-if="saveLabel"
        class="type-meta inline-flex items-center gap-1.5 data-[tone]:text-feedback-text"
        :data-tone="saveTone"
        role="status"
      >
        {{ saveLabel }}
      </span>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <Button
        :disabled="
          (!dirty && savePhase !== 'error') || actionBusy || conflict || savePhase === 'saving'
        "
        @click="emit('save')"
      >
        <Save :size="15" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "saveDraft") }}
      </Button>

      <Button @click="emit('openSettings')">
        <SlidersHorizontal :size="15" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "editorActionSettings") }}
      </Button>

      <Button
        :aria-label="locale === 'zh-CN' ? 'Markdown 导入 / 导出' : 'Markdown'"
        @click="emit('openMarkdown')"
      >
        <FileCode2 :size="15" class="shrink-0" aria-hidden="true" />
        Markdown
      </Button>

      <Button @click="emit('openPreview')">
        <Eye :size="15" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "editorActionPreview") }}
      </Button>

      <Button v-if="hasPost" @click="emit('openHistory')">
        <History :size="15" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "editorActionHistory") }}
      </Button>

      <Button variant="primary" :disabled="conflict || actionBusy" @click="emit('openPublish')">
        <Send :size="15" class="shrink-0" aria-hidden="true" />
        {{ publishLabel }}
      </Button>

      <ActionMenu
        :label="t(locale, 'moreActions')"
        trigger-variant="button"
        :disabled="actionBusy"
        :items="moreMenuItems"
      />
    </div>
  </div>
</template>
