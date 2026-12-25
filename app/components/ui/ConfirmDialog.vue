<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import Button from "./Button.vue";
import Dialog, { type DialogFeedback, type FocusReturnTarget } from "./Dialog.vue";
import FeedbackNote from "./FeedbackNote.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    message: string;
    feedback?: DialogFeedback | null;
    destructive?: boolean;
    confirmLabel?: string;
    cancelLabel?: string;
    busy?: boolean;
    dismissible?: boolean;
    returnFocusTo?: FocusReturnTarget;
  }>(),
  {
    destructive: false,
    busy: false,
    dismissible: undefined,
  },
);

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const canDismiss = computed(() => props.dismissible ?? !props.busy);
</script>

<template>
  <Dialog
    :open="props.open"
    :title="props.title"
    :dismissible="canDismiss"
    :return-focus-to="props.returnFocusTo"
    initial-focus-selector="[data-confirm-cancel]"
    @close="emit('close')"
  >
    <div class="grid gap-4 content-start">
      <FeedbackNote :tone="props.destructive ? 'error' : 'info'">{{ props.message }}</FeedbackNote>
      <FeedbackNote
        v-if="props.feedback"
        :tone="props.feedback.tone"
        :role="props.feedback.tone === 'error' ? 'alert' : 'status'"
      >
        {{ props.feedback.message }}
      </FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button data-confirm-cancel="" :disabled="props.busy" @click="emit('close')">
          {{ props.cancelLabel ?? t(locale, "cancel") }}
        </Button>
        <Button
          variant="primary"
          :tone="props.destructive ? 'error' : undefined"
          :disabled="props.busy"
          @click="emit('confirm')"
        >
          {{ props.confirmLabel ?? t(locale, "confirm") }}
        </Button>
      </div>
    </div>
  </Dialog>
</template>
