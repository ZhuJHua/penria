import { defineStore } from "pinia";
import { onScopeDispose, ref } from "vue";

export type FeedbackTone = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  message: string;
  tone?: FeedbackTone;
  leaving: boolean;
}

export const useToastStore = defineStore("toast", () => {
  const toastItem = ref<ToastItem | null>(null);
  let toastTimer: number | null = null;
  let toastExitTimer: number | null = null;
  let toastSeq = 0;

  function clearToastTimers() {
    if (typeof window === "undefined") return;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toastExitTimer !== null) {
      window.clearTimeout(toastExitTimer);
      toastExitTimer = null;
    }
  }

  onScopeDispose(clearToastTimers);

  function dismissToast() {
    clearToastTimers();
    if (!toastItem.value) return;
    toastItem.value = { ...toastItem.value, leaving: true };
    if (typeof window !== "undefined") {
      toastExitTimer = window.setTimeout(() => {
        toastItem.value = null;
        toastExitTimer = null;
      }, 160);
    } else {
      toastItem.value = null;
    }
  }

  function toast(message: string, tone?: FeedbackTone) {
    clearToastTimers();
    const id = ++toastSeq;
    toastItem.value = { id, message, tone, leaving: false };
    if (typeof window !== "undefined") {
      toastTimer = window.setTimeout(
        () => {
          dismissToast();
        },
        tone === "error" ? 6000 : 3200,
      );
    }
  }

  return {
    toastItem,
    toast,
    dismissToast,
  };
});
