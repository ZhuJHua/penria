<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import EditorDialog from "./EditorDialog.vue";

withDefaults(
  defineProps<{
    open: boolean;
    locale: Locale;
    title: string;
    message: string;
    confirmLabel?: string;
    destructive?: boolean;
    busy?: boolean;
  }>(),
  {
    confirmLabel: undefined,
    destructive: false,
    busy: false,
  },
);

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();
</script>

<template>
  <EditorDialog
    :open="open"
    :title="title"
    :locale="locale"
    :dismissible="!busy"
    @close="!busy && emit('close')"
  >
    <div class="form-stack">
      <p>{{ message }}</p>
      <div class="od-cluster">
        <button type="button" class="button" :disabled="busy" @click="emit('close')">
          {{ t(locale, "cancel") }}
        </button>
        <button
          type="button"
          class="button primary"
          :data-tone="destructive ? 'error' : undefined"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ confirmLabel || t(locale, "confirm") }}
        </button>
      </div>
    </div>
  </EditorDialog>
</template>
