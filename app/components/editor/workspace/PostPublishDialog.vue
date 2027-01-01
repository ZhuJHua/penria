<script setup lang="ts">
import { Send } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { type Locale, t, tf } from "#shared/i18n/admin";
import {
  Button,
  DateTimePicker,
  Dialog,
  Field,
  SegmentedControl,
  type SegmentedOption,
} from "~/components/ui";
import { isScheduledTime } from "~/utils/format";
import { EDITOR_UI } from "../editor-helpers";

const props = defineProps<{
  open: boolean;
  locale: Locale;
  title: string;
  slug: string;
  categoryName: string | null;
  publishAt: string;
  isPublished: boolean;
  isScheduled: boolean;
  busy: boolean;
  scheduleError: string | null;
}>();

const emit = defineEmits<{
  close: [];
  submit: [mode: "now" | "schedule", publishAtLocal: string];
  clearScheduleError: [];
}>();

const publishTiming = ref<"now" | "schedule">("now");
const scheduleDraft = ref("");

const localTimeZone = computed(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local");

const timingOptions = computed<SegmentedOption<"now" | "schedule">[]>(() => [
  { value: "now", label: t(props.locale, "editorPublishNow") },
  { value: "schedule", label: t(props.locale, "editorPublishScheduled") },
]);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    publishTiming.value = isScheduledTime(props.publishAt) ? "schedule" : "now";
    scheduleDraft.value = props.publishAt;
    emit("clearScheduleError");
  },
);

function onTimingChange(value: "now" | "schedule") {
  publishTiming.value = value;
  emit("clearScheduleError");
}

function focusScheduleInput() {
  requestAnimationFrame(() => {
    const root = document.getElementById("publish-schedule-input");
    const segment = root?.querySelector<HTMLElement>("[role='spinbutton'], [tabindex]");
    (segment ?? root)?.focus();
  });
}

defineExpose({ focusScheduleInput });
</script>

<template>
  <Dialog
    id="dialog-editor-publish"
    :open="open"
    :title="t(locale, 'editorPublishTiming')"
    :dismissible="!busy"
    @close="!busy && emit('close')"
  >
    <div class="grid gap-4">
      <div class="min-w-0 grid gap-1.5 px-3.5 py-3 bg-inset border border-hairline rounded-control">
        <strong class="min-w-0 [overflow-wrap:anywhere]">
          {{ title.trim() || t(locale, "untitled") }}
        </strong>
        <span :class="[EDITOR_UI.meta, 'min-w-0 [overflow-wrap:anywhere]']">
          /posts/{{ slug.trim() || "auto" }}{{ categoryName ? ` · ${categoryName}` : "" }}
        </span>
      </div>

      <SegmentedControl
        :model-value="publishTiming"
        group-id="editor-publish-timing"
        :label="t(locale, 'editorPublishTiming')"
        :options="timingOptions"
        :disabled="busy"
        @update:model-value="onTimingChange"
      />

      <Field
        v-if="publishTiming === 'schedule'"
        :label="t(locale, 'editorMetaSchedule')"
        html-for="publish-schedule-input"
        :hint="tf(locale, 'editorLocalTimezoneHint', { tz: localTimeZone })"
        :error="scheduleError"
      >
        <DateTimePicker
          id="publish-schedule-input"
          v-model="scheduleDraft"
          :locale="locale"
          :disabled="busy"
          @update:model-value="emit('clearScheduleError')"
        />
      </Field>

      <div
        class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3 border-t border-hairline"
      >
        <Button :disabled="busy" @click="emit('close')">
          {{ t(locale, "cancel") }}
        </Button>
        <Button
          variant="primary"
          :disabled="busy"
          @click="emit('submit', publishTiming, scheduleDraft)"
        >
          <Send :size="14" class="shrink-0" aria-hidden="true" />
          {{
            publishTiming === "schedule"
              ? t(locale, "editorPublishScheduled")
              : isPublished && !isScheduled
                ? t(locale, "editorActionUpdate")
                : t(locale, "editorPublishNow")
          }}
        </Button>
      </div>
    </div>
  </Dialog>
</template>
