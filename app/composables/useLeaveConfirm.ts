import { onScopeDispose, type Ref, ref } from "vue";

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
  const confirmOpen = ref(false);
  let pending: PromiseWithResolvers<boolean> | null = null;

  function settle(allowed: boolean): void {
    pending?.resolve(allowed);
    pending = null;
    confirmOpen.value = false;
  }

  function requestConfirm(): Promise<boolean> {
    pending ??= Promise.withResolvers<boolean>();
    confirmOpen.value = true;
    return pending.promise;
  }

  function confirmLeave(): void {
    settle(true);
  }

  function cancelLeave(): void {
    settle(false);
  }

  if (options?.isDirty) {
    const { isDirty } = options;
    onBeforeRouteLeave(() => (isDirty() ? requestConfirm() : true));
  }

  onScopeDispose(cancelLeave);

  return {
    confirmOpen,
    requestConfirm,
    confirmLeave,
    cancelLeave,
  };
}
