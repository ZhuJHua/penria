// @vitest-environment happy-dom
import * as rekaUi from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { useToastStore } from "~/stores/toast";
import * as dialogShared from "./dialog-shared";
import { loadSfc, loadSfcModule, mountComponent } from "./test-sfc-harness";

const DIALOG_OVERRIDES = {
  "./dialog-shared": dialogShared,
};

function loadDialogSfc(filename: "Dialog.vue" | "ConfirmDialog.vue") {
  return loadSfc(filename, DIALOG_OVERRIDES);
}

function dispatchEscape(target: EventTarget = document) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function dispatchPointerDown(target: EventTarget) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
}

function openDropdownTrigger(trigger: HTMLButtonElement) {
  trigger.focus();
  trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

function selectDropdownItem(item: HTMLElement) {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  item.focus();
  item.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

function hasAriaHiddenAncestor(el: Element | null): boolean {
  let current: Element | null = el;
  while (current && current !== document.body) {
    if (current.getAttribute("aria-hidden") === "true") {
      return true;
    }
    current = current.parentElement;
  }
  return false;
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
    const Dialog = loadDialogSfc("Dialog.vue");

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
    const Dialog = loadDialogSfc("Dialog.vue");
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

  it("keeps Dialog open when clicking a Toast (via Reka DismissableLayerBranch) or dismissing a child Popover, then closes on 2nd Escape", async () => {
    const Dialog = loadDialogSfc("Dialog.vue");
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
    // Wait a macrotask so Reka DismissableLayer attaches its deferred document pointerdown listener.
    await new Promise((r) => setTimeout(r, 0));

    // 1. Trigger error toast and click its dismiss button: Dialog MUST stay open via DismissableLayerBranch.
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
    const Dialog = loadDialogSfc("Dialog.vue");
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
    const ConfirmDialog = loadDialogSfc("ConfirmDialog.vue");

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

    // Clicking Cancel emits close ONLY, never confirm.
    onConfirm.mockClear();
    cancelBtn.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    // Case 1: dismissible omitted, busy: false -> dismissible is true.
    onClose.mockClear();
    expect(closeBtn.disabled).toBe(false);
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(3);

    // Case 2: dismissible omitted, busy: true -> blocks all dismissal and confirm.
    onClose.mockClear();
    onConfirm.mockClear();
    busy.value = true;
    await nextTick();
    expect(closeBtn.disabled).toBe(true);
    expect(confirmBtn.disabled).toBe(true);
    confirmBtn.click();
    closeBtn.click();
    dispatchEscape(document);
    backdrop.click();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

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

  it("never emits close when Confirm is activated across microtask flushes between pointerdown/capture and click/keydown", async () => {
    const ConfirmDialog = loadDialogSfc("ConfirmDialog.vue");
    const open = ref(true);
    const events: string[] = [];

    const mounted = mountComponent({
      setup() {
        return () =>
          h(ConfirmDialog, {
            open: open.value,
            title: "Leave editor?",
            message: "Unsaved changes will be lost.",
            onClose: () => {
              events.push("close");
              open.value = false;
            },
            onConfirm: () => {
              events.push("confirm");
            },
          });
      },
    });
    await nextTick();
    await nextTick();

    const confirmBtn = document.body.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    expect(confirmBtn).not.toBeNull();

    // Simulate real browser pointerdown -> microtask checkpoint -> click sequence.
    confirmBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    await Promise.resolve();
    confirmBtn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
    await Promise.resolve();
    confirmBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await nextTick();

    expect(events).toEqual(["confirm"]);
    expect(open.value).toBe(true);

    // Simulate keyboard activation with microtask flush between keydown and click.
    confirmBtn.focus();
    confirmBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    confirmBtn.click();
    await Promise.resolve();
    await nextTick();

    expect(events).toEqual(["confirm", "confirm"]);
    expect(open.value).toBe(true);

    mounted.unmount();
  });
});

describe("ToastViewport aria-hidden isolation with modal dialogs", () => {
  it("keeps ToastViewport accessible (zero aria-hidden ancestors) when a modal Dialog opens BEFORE a toast triggers", async () => {
    const Dialog = loadDialogSfc("Dialog.vue");
    const ToastViewport = loadSfc("ToastViewport.vue");

    const dialogOpen = ref(true);
    const onClose = vi.fn(() => {
      dialogOpen.value = false;
    });

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", { id: "app-root" }, [
            h(Dialog, { open: dialogOpen.value, title: "Modal first", onClose }),
            h(ToastViewport),
          ]);
      },
    });

    // Wait 3 nextTicks so Reka's useHideOthers (2 nextTicks) runs hideOthers(dialogContent).
    await nextTick();
    await nextTick();
    await nextTick();
    await new Promise((r) => setTimeout(r, 0));

    // Confirm hideOthers actually hid the page container behind the modal.
    expect(mounted.container.getAttribute("aria-hidden")).toBe("true");

    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    expect(viewport).not.toBeNull();
    expect(hasAriaHiddenAncestor(viewport)).toBe(false);

    // Trigger error toast AFTER the modal dialog is already open and aria-hidden is active.
    const toastStore = useToastStore();
    toastStore.toast("Save failed while modal open", "error");
    await nextTick();
    await nextTick();

    const toastItem = document.body.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(toastItem).not.toBeNull();
    expect(hasAriaHiddenAncestor(toastItem)).toBe(false);

    // Clicking toast dismiss must NOT close the modal Dialog.
    const dismissBtn = toastItem.querySelector<HTMLButtonElement>("button")!;
    expect(dismissBtn).not.toBeNull();
    expect(hasAriaHiddenAncestor(dismissBtn)).toBe(false);
    dispatchPointerDown(dismissBtn);
    dismissBtn.click();
    await nextTick();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogOpen.value).toBe(true);
    expect(toastStore.toastItem?.leaving).toBe(true);

    mounted.unmount();
  });

  it("keeps ToastViewport accessible (zero aria-hidden ancestors) when a toast triggers BEFORE ConfirmDialog opens", async () => {
    const ConfirmDialog = loadDialogSfc("ConfirmDialog.vue");
    const ToastViewport = loadSfc("ToastViewport.vue");

    const open = ref(false);
    const onClose = vi.fn(() => {
      open.value = false;
    });

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", { id: "app-root" }, [
            h(ConfirmDialog, {
              open: open.value,
              title: "Confirm delete",
              message: "Cannot be undone.",
              onClose,
            }),
            h(ToastViewport),
          ]);
      },
    });
    await nextTick();

    // Trigger toast FIRST.
    const toastStore = useToastStore();
    toastStore.toast("Network hiccup", "error");
    await nextTick();
    await nextTick();

    // Now open modal ConfirmDialog and let useHideOthers run.
    open.value = true;
    await nextTick();
    await nextTick();
    await nextTick();
    await new Promise((r) => setTimeout(r, 0));

    expect(mounted.container.getAttribute("aria-hidden")).toBe("true");

    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    const toastItem = document.body.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(toastItem).not.toBeNull();
    expect(hasAriaHiddenAncestor(viewport)).toBe(false);
    expect(hasAriaHiddenAncestor(toastItem)).toBe(false);

    // Dismissing toast keeps ConfirmDialog open.
    const dismissBtn = toastItem.querySelector<HTMLButtonElement>("button")!;
    dispatchPointerDown(dismissBtn);
    dismissBtn.click();
    await nextTick();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(open.value).toBe(true);

    mounted.unmount();
  });
});

describe("ActionMenu -> Dialog / ConfirmDialog focus restoration", () => {
  it.each(["icon", "button"] as const)(
    "restores focus to ActionMenu trigger (%s variant) after opening ConfirmDialog and pressing Escape",
    async (triggerVariant) => {
      const ActionMenu = loadSfc("ActionMenu.vue");
      const ConfirmDialog = loadDialogSfc("ConfirmDialog.vue");

      const confirmOpen = ref(false);
      const mounted = mountComponent({
        setup() {
          return () =>
            h(rekaUi.TooltipProvider, { delayDuration: 0 }, () => [
              h(
                ActionMenu,
                {
                  label: "Row actions",
                  triggerVariant,
                  items: [
                    {
                      id: "delete",
                      label: "Delete item",
                      tone: "error",
                      onSelect: () => {
                        confirmOpen.value = true;
                      },
                    },
                  ],
                },
                triggerVariant === "button" ? { trigger: () => "Actions" } : undefined,
              ),
              h(ConfirmDialog, {
                open: confirmOpen.value,
                title: "Delete item",
                message: "Are you sure?",
                destructive: true,
                onClose: () => {
                  confirmOpen.value = false;
                },
              }),
            ]);
        },
      });
      await nextTick();

      const triggerBtn = mounted.container.querySelector<HTMLButtonElement>("button")!;
      expect(triggerBtn).not.toBeNull();

      openDropdownTrigger(triggerBtn);
      await nextTick();
      await nextTick();

      const deleteItem = document.body.querySelector<HTMLElement>('[role="menuitem"]')!;
      expect(deleteItem).not.toBeNull();
      selectDropdownItem(deleteItem);

      // ConfirmDialog opens, DropdownMenu closes, and Cancel button receives focus.
      await vi.waitFor(() => {
        expect(document.body.querySelector('[role="alertdialog"]')).not.toBeNull();
        expect(document.body.querySelector('[role="menu"][data-state="open"]')).toBeNull();
      });
      const cancelBtn = document.body.querySelector<HTMLButtonElement>("[data-confirm-cancel]")!;
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(cancelBtn);
      });

      // Pressing Escape closes ConfirmDialog and returns focus to ActionMenu's trigger button.
      dispatchEscape(document);
      await vi.waitFor(() => {
        expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
      });
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(triggerBtn);
      });

      mounted.unmount();
    },
  );

  it("restores focus to ActionMenu icon trigger after opening Dialog and pressing Escape", async () => {
    const ActionMenu = loadSfc("ActionMenu.vue");
    const Dialog = loadDialogSfc("Dialog.vue");

    const dialogOpen = ref(false);
    const mounted = mountComponent({
      setup() {
        return () =>
          h(rekaUi.TooltipProvider, { delayDuration: 0 }, () => [
            h(ActionMenu, {
              label: "Post actions",
              triggerVariant: "icon",
              items: [
                {
                  id: "rename",
                  label: "Rename",
                  onSelect: () => {
                    dialogOpen.value = true;
                  },
                },
              ],
            }),
            h(
              Dialog,
              {
                open: dialogOpen.value,
                title: "Rename post",
                onClose: () => {
                  dialogOpen.value = false;
                },
              },
              {
                default: () => h("input", { type: "text", "data-rename-input": "" }),
              },
            ),
          ]);
      },
    });
    await nextTick();

    const triggerBtn = mounted.container.querySelector<HTMLButtonElement>("button")!;
    openDropdownTrigger(triggerBtn);
    await nextTick();
    await nextTick();

    const renameItem = document.body.querySelector<HTMLElement>('[role="menuitem"]')!;
    selectDropdownItem(renameItem);

    await vi.waitFor(() => {
      const input = document.body.querySelector<HTMLInputElement>("[data-rename-input]");
      expect(input).not.toBeNull();
      expect(document.activeElement).toBe(input);
    });

    dispatchEscape(document);
    await vi.waitFor(() => {
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(triggerBtn);
    });

    mounted.unmount();
  });
});

describe("dialog-shared helpers & re-exports", () => {
  it("re-exports dialogStyles and helpers from Dialog.vue and covers all dialog variants", () => {
    const dialogMod = loadSfcModule("Dialog.vue", DIALOG_OVERRIDES);
    expect(dialogMod.dialogStyles).toBe(dialogShared.dialogStyles);
    expect(dialogMod.useDialogReturnFocus).toBe(dialogShared.useDialogReturnFocus);
    expect(dialogMod.useNavDrawer).toBe(dialogShared.useNavDrawer);
    expect(dialogMod.hasHigherDismissableLayer).toBe(dialogShared.hasHigherDismissableLayer);

    const search = dialogShared.dialogStyles({ variant: "search" });
    expect(search.overlay()).toContain("z-(--z-dialog)");
    expect(search.overlay()).toContain("motion-reduce:animate-none");
    expect(search.content()).toContain("animate-dialog-in");
    expect(search.content()).toContain("motion-reduce:animate-none");

    const navDrawer = dialogShared.dialogStyles({ variant: "navDrawer" });
    expect(navDrawer.content()).toContain("w-[min(360px,86vw)]");
    expect(navDrawer.content()).toContain("animate-drawer-in");
    expect(navDrawer.content()).toContain("motion-reduce:animate-none");
  });

  it("useNavDrawer defers follow-up actions until close-auto-focus and closes on route or desktop breakpoint change", async () => {
    const mediaChangeListeners: Array<(event: MediaQueryListEvent) => void> = [];
    const matchMediaSpy = vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: false,
          media: query,
          addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
            mediaChangeListeners.push(cb as (event: MediaQueryListEvent) => void);
          },
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );

    const open = ref(true);
    const routePath = ref("/posts");
    const closeOnDesktop = ref(true);
    const onClose = vi.fn(() => {
      open.value = false;
    });
    const afterClose = vi.fn();

    let api!: ReturnType<typeof dialogShared.useNavDrawer>;
    const Harness = defineComponent({
      setup() {
        api = dialogShared.useNavDrawer({
          open: () => open.value,
          close: onClose,
          routePath: () => routePath.value,
          closeOnDesktop: () => closeOnDesktop.value,
        });
        return () => h("div");
      },
    });
    const mounted = mountComponent(Harness);
    await nextTick();

    // Deferred action waits for onCloseAutoFocus and prevents default focus restoration.
    api.requestClose(afterClose);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(afterClose).not.toHaveBeenCalled();

    const closeFocusEvent = new Event("closeAutoFocus", { cancelable: true });
    api.onCloseAutoFocus(closeFocusEvent);
    expect(afterClose).toHaveBeenCalledTimes(1);
    expect(closeFocusEvent.defaultPrevented).toBe(true);

    // When already closed, requestClose runs callback immediately.
    const immediate = vi.fn();
    api.requestClose(immediate);
    expect(immediate).toHaveBeenCalledTimes(1);

    // Route change closes an open drawer.
    open.value = true;
    onClose.mockClear();
    routePath.value = "/archives";
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Desktop breakpoint respects closeOnDesktop guard.
    open.value = true;
    onClose.mockClear();
    closeOnDesktop.value = false;
    for (const listener of mediaChangeListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    expect(onClose).not.toHaveBeenCalled();

    closeOnDesktop.value = true;
    for (const listener of mediaChangeListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    expect(onClose).toHaveBeenCalledTimes(1);

    mounted.unmount();
    expect(matchMediaSpy).toHaveBeenCalledWith("(min-width: 1024px)");
  });
});
