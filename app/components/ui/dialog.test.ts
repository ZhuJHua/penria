// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, ref } from "vue";
import { useToastStore } from "~/stores/toast";
import { loadSfc, mountComponent } from "./test-sfc-harness";

function dispatchEscape(target: EventTarget = document) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function dispatchPointerDown(target: EventTarget) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("Dialog.vue (Reka Dialog)", () => {
  it("mounts DialogOverlay and DialogContent into body with semantic --z-dialog elevation, focuses body action, and restores focus on close", async () => {
    const Dialog = loadSfc("Dialog.vue");

    const trigger = document.createElement("button");
    trigger.type = "button";
    document.body.appendChild(trigger);
    trigger.focus();

    const open = ref(true);
    const onClose = vi.fn(() => {
      open.value = false;
    });

    const mounted = mountComponent({
      setup() {
        return () =>
          h(
            Dialog,
            {
              open: open.value,
              title: "Draft preview",
              size: "wide",
              feedback: { tone: "info", message: "Preview ready" },
              onClose,
            },
            {
              default: () => h("button", { type: "button", "data-body-action": "" }, "Preview"),
            },
          );
      },
    });
    await nextTick();
    await nextTick();

    const backdrop = document.body.querySelector<HTMLElement>("[data-dialog-backdrop]")!;
    const surface = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.getAttribute("data-state")).toBe("open");
    expect(backdrop.className).toContain("z-(--z-dialog)");
    expect(surface).not.toBeNull();
    expect(surface.className).toContain("z-(--z-dialog)");
    expect(surface.className).toContain("920px");
    expect(surface.querySelector('[role="status"]')?.textContent).toContain("Preview ready");

    const bodyAction = surface.querySelector<HTMLButtonElement>("[data-body-action]")!;
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(bodyAction);
    });

    // Escape closes the dialog and restores focus to trigger.
    dispatchEscape(document);
    await nextTick();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);

    // Reopening works cleanly.
    open.value = true;
    await nextTick();
    await nextTick();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mounted.unmount();
  });

  it("renders drawer variant edge-flush with 88vw mobile max width and drawer animation classes", async () => {
    const Dialog = loadSfc("Dialog.vue");
    const mounted = mountComponent({
      render: () => h(Dialog, { open: true, title: "Settings drawer", variant: "drawer" }),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(surface.getAttribute("data-variant")).toBe("drawer");
    expect(surface.className).toContain("w-[min(440px,88vw)]");
    expect(surface.className).toContain("h-dvh");
    expect(surface.className).toContain("rounded-none");
    expect(surface.className).toContain("animate-drawer-in");
    expect(surface.className).toContain("animate-drawer-out");

    mounted.unmount();
  });

  it("keeps Dialog open when clicking a Toast or dismissing a child Popover, then closes on 2nd Escape", async () => {
    const Dialog = loadSfc("Dialog.vue");
    const Popover = loadSfc("Popover.vue");
    const ToastViewport = loadSfc("ToastViewport.vue");

    const dialogOpen = ref(true);
    const popoverOpen = ref(false);
    const onClose = vi.fn(() => {
      dialogOpen.value = false;
    });

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", [
            h(
              Dialog,
              { open: dialogOpen.value, title: "Layered modal", onClose },
              {
                default: () =>
                  h(
                    Popover,
                    {
                      open: popoverOpen.value,
                      "onUpdate:open": (v: boolean) => {
                        popoverOpen.value = v;
                      },
                    },
                    {
                      trigger: () =>
                        h("button", { type: "button", "data-pop-trigger": "" }, "Open popover"),
                      default: () => h("div", { "data-pop-body": "" }, "Popover body"),
                    },
                  ),
              },
            ),
            h(ToastViewport),
          ]);
      },
    });
    await nextTick();
    await nextTick();

    // 1. Trigger error toast and click its dismiss button: Dialog MUST stay open.
    const toastStore = useToastStore();
    toastStore.toast("Save failed", "error");
    await nextTick();
    await nextTick();

    const toastViewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    const dismissBtn = toastViewport.querySelector<HTMLButtonElement>("button")!;
    expect(dismissBtn).not.toBeNull();
    dispatchPointerDown(dismissBtn);
    dismissBtn.click();
    await nextTick();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogOpen.value).toBe(true);

    // 2. Open nested Popover inside Dialog; 1st Escape closes ONLY Popover while Dialog stays open.
    popoverOpen.value = true;
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-pop-body]")).not.toBeNull();
    });

    dispatchEscape(document);
    await vi.waitFor(() => {
      expect(popoverOpen.value).toBe(false);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogOpen.value).toBe(true);

    // 3. Reopen nested Popover; outside click on backdrop closes ONLY Popover while Dialog stays open.
    popoverOpen.value = true;
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-pop-body]")).not.toBeNull();
    });
    // Wait a macrotask so Reka DismissableLayer attaches its deferred document pointerdown listener.
    await new Promise((r) => setTimeout(r, 0));
    const backdrop = document.body.querySelector<HTMLElement>("[data-dialog-backdrop]")!;
    dispatchPointerDown(backdrop);
    await vi.waitFor(() => {
      expect(popoverOpen.value).toBe(false);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogOpen.value).toBe(true);

    // 4. Final Escape now closes Dialog cleanly.
    dispatchEscape(document);
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(dialogOpen.value).toBe(false);

    mounted.unmount();
  });

  it("blocks close button, Escape, and outside click when dismissible is false", async () => {
    const Dialog = loadSfc("Dialog.vue");
    const onClose = vi.fn();

    const mounted = mountComponent({
      render: () => h(Dialog, { open: true, title: "Locked modal", dismissible: false, onClose }),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    const closeBtn = surface.querySelector<HTMLButtonElement>("[data-dialog-close]")!;
    expect(closeBtn.disabled).toBe(true);

    closeBtn.click();
    dispatchEscape(document);
    dispatchPointerDown(document.body.querySelector("[data-dialog-backdrop]")!);
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();

    mounted.unmount();
  });
});

describe("ConfirmDialog.vue (Reka AlertDialog)", () => {
  it("renders alertdialog, focuses cancel button, emits confirm without close, and honors busy/dismissible guards", async () => {
    const ConfirmDialog = loadSfc("ConfirmDialog.vue");

    const busy = ref(false);
    const dismissible = ref<boolean | undefined>(undefined);
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const mounted = mountComponent({
      setup() {
        return () => {
          const props: Record<string, unknown> = {
            open: true,
            title: "Delete post",
            message: "Are you sure?",
            feedback: { tone: "error", message: "Delete failed" },
            destructive: true,
            busy: busy.value,
            onClose,
            onConfirm,
          };
          if (dismissible.value !== undefined) {
            props.dismissible = dismissible.value;
          }
          return h(ConfirmDialog, props);
        };
      },
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const backdrop = document.body.querySelector<HTMLElement>("[data-dialog-backdrop]")!;
    expect(surface).not.toBeNull();
    expect(surface.className).toContain("z-(--z-dialog)");
    expect(backdrop.className).toContain("z-(--z-dialog)");
    expect(surface.querySelector('[role="alert"]')?.textContent).toContain("Delete failed");

    const cancelBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-cancel]")!;
    const confirmBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    const closeBtn = surface.querySelector<HTMLButtonElement>("[data-dialog-close]")!;

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(cancelBtn);
    });

    // Clicking Confirm emits confirm ONLY, never close.
    confirmBtn.click();
    await nextTick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Case 1: dismissible omitted, busy: false -> dismissible is true.
    expect(closeBtn.disabled).toBe(false);
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(3);

    // Case 2: dismissible omitted, busy: true -> blocks all dismissal.
    onClose.mockClear();
    busy.value = true;
    await nextTick();
    expect(closeBtn.disabled).toBe(true);
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();

    // Case 3: explicit dismissible: false while busy: false -> blocks dismissal.
    busy.value = false;
    dismissible.value = false;
    await nextTick();
    expect(closeBtn.disabled).toBe(true);
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();

    // Case 4: explicit dismissible: true while busy: true -> allows dismissal.
    busy.value = true;
    dismissible.value = true;
    await nextTick();
    expect(closeBtn.disabled).toBe(false);
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(3);

    mounted.unmount();
  });
});
