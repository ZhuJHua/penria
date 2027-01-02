<script setup lang="ts">
import { Send } from "@lucide/vue";
import {
  Button,
  type DateControlHandle,
  DateTimePicker,
  Dialog,
  Field,
  Icon,
  SegmentedControl,
  type SegmentedOption,
  Surface,
} from "@penria/ui";
import { computed, nextTick, ref, watch } from "vue";
import { type Locale, t, tf } from "#shared/i18n/admin";
import { isScheduledTime } from "~/utils/format";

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
  publish: (
    mode: "now" | "schedule",
    publishAtLocal: string,
  ) => Promise<"schedule_time_past" | undefined>;
}>();

const emit = defineEmits<{
  close: [];
}>();

const publishTiming = ref<"now" | "schedule">("now");
const scheduleDraft = ref("");
const scheduleError = ref<string | null>(null);

const localTimeZone = computed(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local");

const scheduleRef = ref<DateControlHandle | null>(null);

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
    scheduleError.value = null;
  },
  { immediate: true },
);

function onTimingChange(value: "now" | "schedule") {
  publishTiming.value = value;
  scheduleError.value = null;
}

async function submit() {
  const mode = publishTiming.value;
  const time = scheduleDraft.value;
  scheduleError.value = null;
  if (mode === "schedule" && !isScheduledTime(time)) {
    scheduleError.value = t(
      props.locale,
      time.trim() ? "scheduleTimePast" : "editorMetaScheduleHint",
    );
  } else if ((await props.publish(mode, time)) === "schedule_time_past") {
    scheduleError.value = t(props.locale, "scheduleTimePast");
  }
  if (scheduleError.value) {
    await nextTick();
    scheduleRef.value?.focus();
  }
}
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
      <Surface class="gap-1.5 px-3.5 py-3">
        <strong class="min-w-0 [overflow-wrap:anywhere]">
          {{ title.trim() || t(locale, "untitled") }}
        </strong>
        <span class="type-meta min-w-0 [overflow-wrap:anywhere]">
          /posts/{{ slug.trim() || "auto" }}{{ categoryName ? ` · ${categoryName}` : "" }}
        </span>
      </Surface>

      <SegmentedControl
        :model-value="publishTiming"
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
          ref="scheduleRef"
          v-model="scheduleDraft"
          :disabled="busy"
          @update:model-value="scheduleError = null"
        />
      </Field>

      <div
        class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-3 border-t border-hairline"
      >
        <Button :disabled="busy" @click="emit('close')">
          {{ t(locale, "cancel") }}
        </Button>
        <Button variant="primary" :disabled="busy" @click="submit">
          <Icon :icon="Send" :size="14" />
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
