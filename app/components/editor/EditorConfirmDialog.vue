<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import EditorDialog from "./EditorDialog.vue";
import { EDITOR_UI } from "./editor-helpers";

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
    <div class="grid gap-4 content-start">
      <p>{{ message }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" :class="EDITOR_UI.button" :disabled="busy" @click="emit('close')">
          {{ t(locale, "cancel") }}
        </button>
        <button
          type="button"
          :class="destructive ? EDITOR_UI.buttonDangerPrimary : EDITOR_UI.buttonPrimary"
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
