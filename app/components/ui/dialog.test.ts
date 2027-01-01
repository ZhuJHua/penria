// @vitest-environment happy-dom
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, ref } from "vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import Dialog from "./Dialog.vue";
import { mountComponent } from "./test-sfc-harness";

function dispatchEscape(target: EventTarget = document) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function dispatchPointerDown(target: EventTarget) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("Dialog.vue & ConfirmDialog.vue", () => {
  it("mounts Dialog, focuses body action, restores focus on Escape, and supports drawer variant", async () => {
    const trigger = document.body.appendChild(document.createElement("button"));
    trigger.type = "button";
    trigger.focus();

    const open = ref(true);
    const variant = ref<"dialog" | "drawer">("dialog");
    const onClose = vi.fn(() => {
      open.value = false;
    });

    const mounted = mountComponent({
      setup: () => () =>
        h(
          Dialog,
          {
            open: open.value,
            title: "Draft preview",
            variant: variant.value,
            feedback: { tone: "info", message: "Preview ready" },
            onClose,
          },
          { default: () => h("button", { type: "button", "data-body-action": "" }, "Preview") },
        ),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(surface.querySelector('[role="status"]')?.textContent).toContain("Preview ready");
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(surface.querySelector("[data-body-action]")),
    );

    dispatchEscape();
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);

    variant.value = "drawer";
    open.value = true;
    await nextTick();
    await nextTick();
    expect(document.body.querySelector('[role="dialog"]')?.getAttribute("data-variant")).toBe(
      "drawer",
    );
    mounted.unmount();
  });

  it("dismisses nested Popover before Dialog and blocks dismissal when dismissible is false", async () => {
    const dialogOpen = ref(true);
    const popoverOpen = ref(false);
    const dismissible = ref(true);
    const onClose = vi.fn(() => {
      dialogOpen.value = false;
    });

    const mounted = mountComponent({
      setup: () => () =>
        h(
          Dialog,
          { open: dialogOpen.value, title: "Layered", dismissible: dismissible.value, onClose },
          {
            default: () =>
              h(
                PopoverRoot,
                {
                  open: popoverOpen.value,
                  "onUpdate:open": (v: boolean) => (popoverOpen.value = v),
                },
                () => [
                  h(PopoverTrigger, { asChild: true }, () =>
                    h("button", { type: "button" }, "Open"),
                  ),
                  h(PopoverPortal, null, () =>
                    h(PopoverContent, null, () => h("div", { "data-pop-body": "" }, "Popover")),
                  ),
                ],
              ),
          },
        ),
    });
    await nextTick();
    await nextTick();
    await new Promise((r) => setTimeout(r, 0));

    popoverOpen.value = true;
    await vi.waitFor(() => expect(document.body.querySelector("[data-pop-body]")).not.toBeNull());
    dispatchEscape();
    await vi.waitFor(() => expect(popoverOpen.value).toBe(false));
    expect(onClose).not.toHaveBeenCalled();

    dismissible.value = false;
    await nextTick();
    const closeBtn = document.body.querySelector<HTMLButtonElement>("[data-dialog-close]")!;
    expect(closeBtn.disabled).toBe(true);
    closeBtn.click();
    dispatchEscape();
    dispatchPointerDown(document.body.querySelector("[data-dialog-backdrop]")!);
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    mounted.unmount();
  });

  it("renders ConfirmDialog alertdialog, focuses cancel, emits confirm/close, and guards busy state", async () => {
    const busy = ref(false);
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const mounted = mountComponent({
      setup: () => () =>
        h(ConfirmDialog, {
          open: true,
          title: "Delete post",
          message: "Are you sure?",
          destructive: true,
          busy: busy.value,
          onClose,
          onConfirm,
        }),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const cancelBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-cancel]")!;
    const confirmBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    await vi.waitFor(() => expect(document.activeElement).toBe(cancelBtn));

    confirmBtn.click();
    await nextTick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    cancelBtn.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    onConfirm.mockClear();
    busy.value = true;
    await nextTick();
    expect(confirmBtn.disabled).toBe(true);
    confirmBtn.click();
    dispatchEscape();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    mounted.unmount();
  });
});
