<script lang="ts">
import { tv } from "./tv";

const toastViewportStyles = tv({
  slots: {
    viewport: [
      "fixed z-(--z-toast) bottom-[max(1.5rem,calc(1rem+env(safe-area-inset-bottom)))] end-[max(var(--gutter),env(safe-area-inset-right))]",
      "flex flex-col gap-2 max-w-[calc(100%-2*var(--gutter))] m-0 p-0 list-none outline-none pointer-events-none",
    ],
    toast: [
      "pointer-events-auto rounded-panel bg-ink text-paper px-3.5 py-[9px] text-control wrap-anywhere shadow-popover",
      "data-[state=open]:animate-toast-in data-[state=closed]:animate-toast-out data-[state=closed]:pointer-events-none",
      "data-[tone]:flex data-[tone]:items-start data-[tone]:gap-1.5 data-[tone]:px-3 data-[tone]:py-2",
      "data-[tone]:border data-[tone]:border-feedback-line data-[tone]:bg-feedback-bg data-[tone]:text-feedback-text",
    ],
    close: [
      "pointer-events-auto -my-0.5 size-7 min-w-7 min-h-7 md:w-7 md:min-h-7 shrink-0 text-current",
      "hover:not-disabled:bg-feedback-line hover:not-disabled:text-current",
    ],
  },
});
</script>

<script setup lang="ts">
import { X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { ToastClose, ToastDescription, ToastProvider, ToastRoot, ToastViewport } from "reka-ui";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import Icon from "./Icon.vue";
import IconButton from "./IconButton.vue";
import SemanticIcon from "./SemanticIcon.vue";

const { locale } = storeToRefs(useSiteStore());
const toastStore = useToastStore();
const { toastItem } = storeToRefs(toastStore);
const { dismissToast } = toastStore;

const styles = toastViewportStyles();
const isError = computed(() => toastItem.value?.tone === "error");

function handleOpenChange(open: boolean) {
  if (!open) {
    dismissToast();
  }
}
</script>

<template>
  <!-- Teleport out of #__nuxt with a persistent aria-live="off" boundary so aria-hidden's
       hideOthers() never marks the toast layer aria-hidden="true" when a modal dialog opens first. -->
  <Teleport to="body">
    <div data-toast-layer="" aria-live="off">
      <ToastProvider :duration="Number.POSITIVE_INFINITY">
        <ToastRoot
          v-if="toastItem"
          :key="toastItem.id"
          :open="!toastItem.leaving"
          :duration="Number.POSITIVE_INFINITY"
          :type="isError ? 'foreground' : 'background'"
          :role="isError ? 'alert' : 'status'"
          :aria-live="isError ? 'assertive' : 'polite'"
          :data-tone="toastItem.tone"
          :data-motion-leaving="toastItem.leaving ? '' : undefined"
          data-toast-item=""
          :class="styles.toast()"
          @update:open="handleOpenChange"
        >
          <SemanticIcon v-if="toastItem.tone" :tone="toastItem.tone" class="mt-[0.2em] shrink-0" />
          <ToastDescription as="span" class="min-w-0">
            {{ toastItem.message }}
          </ToastDescription>
          <ToastClose v-if="isError" as-child>
            <IconButton
              :label="t(locale, 'dismiss')"
              size="sm"
              :tooltip="false"
              :class="styles.close()"
            >
              <Icon :icon="X" :size="15" />
            </IconButton>
          </ToastClose>
        </ToastRoot>
        <ToastViewport data-toast-viewport="" :class="styles.viewport()" />
      </ToastProvider>
    </div>
  </Teleport>
</template>
