import { customRef, getCurrentScope, onScopeDispose, type Ref } from "vue";

export interface UseLeaveConfirmOptions {
  isDirty?: () => boolean;
}

export interface LeaveConfirmControls {
  confirmOpen: Ref<boolean>;
  requestConfirm: () => Promise<boolean>;
  confirmLeave: () => void;
  cancelLeave: () => void;
}

export function useLeaveConfirm(options?: UseLeaveConfirmOptions): LeaveConfirmControls {
  let open = false;
  let pending: {
    promise: Promise<boolean>;
    resolve: (allowed: boolean) => void;
  } | null = null;

  const confirmOpen = customRef<boolean>((track, trigger) => ({
    get() {
      track();
      return open;
    },
    set(next) {
      if (open === next) return;
      open = next;
      trigger();
      if (!next && pending) {
        const { resolve } = pending;
        pending = null;
        resolve(false);
      }
    },
  }));

  function settle(allowed: boolean): void {
    const current = pending;
    pending = null;
    confirmOpen.value = false;
    current?.resolve(allowed);
  }

  function requestConfirm(): Promise<boolean> {
    if (pending) return pending.promise;
    const { promise, resolve } = Promise.withResolvers<boolean>();
    pending = { promise, resolve };
    confirmOpen.value = true;
    return promise;
  }

  function confirmLeave(): void {
    settle(true);
  }

  function cancelLeave(): void {
    settle(false);
  }

  if (options?.isDirty && typeof onBeforeRouteLeave === "function") {
    const { isDirty } = options;
    onBeforeRouteLeave(() => (isDirty() ? requestConfirm() : true));
  }

  if (getCurrentScope()) {
    onScopeDispose(cancelLeave);
  }

  return {
    confirmOpen,
    requestConfirm,
    confirmLeave,
    cancelLeave,
  };
}
