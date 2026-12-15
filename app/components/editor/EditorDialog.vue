<script setup lang="ts">
import { X } from "lucide-vue-next";
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    locale: Locale;
    variant?: "modal" | "drawer";
    dismissible?: boolean;
    id?: string;
    initialFocusSelector?: string;
  }>(),
  {
    variant: "modal",
    dismissible: true,
    id: undefined,
    initialFocusSelector: undefined,
  },
);

const emit = defineEmits<{
  close: [];
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);

function syncDialog(isOpen: boolean) {
  const el = dialogRef.value;
  if (!el) return;
  if (isOpen) {
    if (!el.open) {
      el.showModal();
    }
    if (props.initialFocusSelector) {
      void nextTick(() => {
        const target = el.querySelector<HTMLElement>(props.initialFocusSelector!);
        target?.focus();
      });
    }
  } else if (el.open) {
    el.close();
  }
}

watch(
  () => props.open,
  (isOpen) => {
    void nextTick(() => syncDialog(isOpen));
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (dialogRef.value?.open) {
    dialogRef.value.close();
  }
});

function handleCancel(event: Event) {
  event.preventDefault();
  if (props.dismissible) {
    emit("close");
  }
}

function handleBackdropClick(event: MouseEvent) {
  if (!props.dismissible) return;
  if (event.target === dialogRef.value) {
    emit("close");
  }
}
</script>

<template>
  <dialog
    :id="id"
    ref="dialogRef"
    class="dialog"
    :class="{ drawer: variant === 'drawer' }"
    :aria-label="title"
    @cancel="handleCancel"
    @click="handleBackdropClick"
    @keydown.esc="handleCancel"
  >
    <div v-if="open" class="dialog-inner">
      <div class="dialog-head">
        <h2>{{ title }}</h2>
        <button
          v-if="dismissible"
          type="button"
          class="quiet icon-button"
          :aria-label="t(locale, 'close')"
          @click="emit('close')"
        >
          <X :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
