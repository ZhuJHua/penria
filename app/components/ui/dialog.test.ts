// @vitest-environment happy-dom
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
  TooltipProvider,
} from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, ref } from "vue";
import { useToastStore } from "~/stores/toast";
import ActionMenu from "./ActionMenu.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import Dialog from "./Dialog.vue";
import { useNavDrawer } from "./dialog-shared";
import ToastViewport from "./ToastViewport.vue";
import { mountComponent } from "./test-sfc-harness";

function dispatchEscape(target: EventTarget = document) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function dispatchPointerDown(target: EventTarget) {
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
}

function hasAriaHiddenAncestor(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur && cur !== document.body) {
    if (cur.getAttribute("aria-hidden") === "true") return true;
    cur = cur.parentElement;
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

describe("Dialog.vue & ConfirmDialog.vue", () => {
  it("mounts Dialog with --z-dialog elevation, focuses body action, restores focus on Escape, and supports drawer variant", async () => {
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
            size: "wide",
            feedback: { tone: "info", message: "Preview ready" },
            onClose,
          },
          { default: () => h("button", { type: "button", "data-body-action": "" }, "Preview") },
        ),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(document.body.querySelector("[data-dialog-backdrop]")?.className).toContain(
      "z-(--z-dialog)",
    );
    expect(surface.className).toContain("z-(--z-dialog)");
    expect(surface.className).toContain("920px");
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
    const drawer = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(drawer.getAttribute("data-variant")).toBe("drawer");
    expect(drawer.className).toContain("w-[min(440px,88vw)]");
    expect(drawer.className).toContain("h-dvh");
    mounted.unmount();
  });

  it("coordinates layered Popover dismissal before Dialog and blocks dismissal when dismissible is false", async () => {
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

    popoverOpen.value = true;
    await vi.waitFor(() => expect(document.body.querySelector("[data-pop-body]")).not.toBeNull());
    await new Promise((r) => setTimeout(r, 0));
    dispatchPointerDown(document.body.querySelector("[data-dialog-backdrop]")!);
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

    dismissible.value = true;
    await nextTick();
    dispatchEscape();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    mounted.unmount();
  });

  it("renders ConfirmDialog alertdialog, focuses cancel, emits confirm without close, and enforces busy/dismissible guards", async () => {
    const busy = ref(false);
    const dismissible = ref<boolean | undefined>(undefined);
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const mounted = mountComponent({
      setup: () => () =>
        h(ConfirmDialog, {
          open: true,
          title: "Delete post",
          message: "Are you sure?",
          feedback: { tone: "error", message: "Delete failed" },
          destructive: true,
          busy: busy.value,
          ...(dismissible.value !== undefined ? { dismissible: dismissible.value } : {}),
          onClose,
          onConfirm,
        }),
    });
    await nextTick();
    await nextTick();

    const surface = document.body.querySelector<HTMLElement>('[role="alertdialog"]')!;
    const backdrop = document.body.querySelector<HTMLElement>("[data-dialog-backdrop]")!;
    const cancelBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-cancel]")!;
    const confirmBtn = surface.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    const closeBtn = surface.querySelector<HTMLButtonElement>("[data-dialog-close]")!;

    expect(surface.querySelector('[role="alert"]')?.textContent).toContain("Delete failed");
    await vi.waitFor(() => expect(document.activeElement).toBe(cancelBtn));

    confirmBtn.click();
    await nextTick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    onConfirm.mockClear();
    cancelBtn.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    onClose.mockClear();
    busy.value = true;
    await nextTick();
    expect(closeBtn.disabled).toBe(true);
    expect(confirmBtn.disabled).toBe(true);
    confirmBtn.click();
    closeBtn.click();
    dispatchEscape();
    backdrop.click();
    await nextTick();
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();

    dismissible.value = true;
    await nextTick();
    closeBtn.click();
    dispatchEscape();
    backdrop.click();
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(3);
    mounted.unmount();
  });
});

describe("ToastViewport isolation, ActionMenu focus return, and useNavDrawer", () => {
  it("keeps ToastViewport free of aria-hidden and dismissible without closing modals before or after modal open", async () => {
    const confirmOpen = ref(false);
    const dialogOpen = ref(false);
    const onClose = vi.fn();
    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(ConfirmDialog, {
            open: confirmOpen.value,
            title: "Confirm",
            message: "Sure?",
            onClose,
          }),
          h(Dialog, { open: dialogOpen.value, title: "Modal", onClose }),
          h(ToastViewport),
        ]),
    });
    const settleModal = async () => {
      await nextTick();
      await nextTick();
      await nextTick();
      await new Promise((r) => setTimeout(r, 0));
    };
    const assertToastDismissable = async () => {
      const item = document.body.querySelector<HTMLElement>("[data-toast-item]")!;
      expect(hasAriaHiddenAncestor(item)).toBe(false);
      const btn = item.querySelector<HTMLButtonElement>("button")!;
      dispatchPointerDown(btn);
      btn.click();
      await nextTick();
      expect(onClose).not.toHaveBeenCalled();
    };

    const toastStore = useToastStore();
    toastStore.toast("Before modal", "error");
    confirmOpen.value = true;
    await settleModal();
    expect(mounted.container.getAttribute("aria-hidden")).toBe("true");
    expect(hasAriaHiddenAncestor(document.body.querySelector("[data-toast-viewport]"))).toBe(false);
    await assertToastDismissable();

    confirmOpen.value = false;
    dialogOpen.value = true;
    await settleModal();
    toastStore.toast("During modal", "error");
    await nextTick();
    await nextTick();
    await assertToastDismissable();
    mounted.unmount();
  });

  it.each(["icon", "button"] as const)(
    "restores focus to ActionMenu (%s trigger) after closing a modal opened from a menu item",
    async (triggerVariant) => {
      const modalOpen = ref(false);
      const closeModal = () => {
        modalOpen.value = false;
      };
      const mounted = mountComponent({
        setup: () => () =>
          h(TooltipProvider, { delayDuration: 0 }, () => [
            h(
              ActionMenu,
              {
                label: "Row actions",
                triggerVariant,
                items: [{ id: "open", label: "Open", onSelect: () => (modalOpen.value = true) }],
              },
              triggerVariant === "button" ? { trigger: () => "Actions" } : {},
            ),
            triggerVariant === "icon"
              ? h(ConfirmDialog, {
                  open: modalOpen.value,
                  title: "Delete",
                  message: "Sure?",
                  onClose: closeModal,
                })
              : h(Dialog, { open: modalOpen.value, title: "Rename", onClose: closeModal }, () =>
                  h("input", { type: "text" }),
                ),
          ]),
      });
      await nextTick();

      const triggerBtn = mounted.container.querySelector<HTMLButtonElement>("button")!;
      triggerBtn.focus();
      triggerBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      triggerBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
      await nextTick();
      await nextTick();

      const item = document.body.querySelector<HTMLElement>('[role="menuitem"]')!;
      item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
      item.focus();
      item.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));

      await vi.waitFor(() => expect(modalOpen.value).toBe(true));
      await nextTick();
      await nextTick();
      dispatchEscape();
      await vi.waitFor(() => expect(modalOpen.value).toBe(false));
      await vi.waitFor(() => expect(document.activeElement).toBe(triggerBtn));
      mounted.unmount();
    },
  );

  it("useNavDrawer defers follow-up actions until close-auto-focus and closes on route or desktop change", async () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];
    vi.spyOn(window, "matchMedia").mockImplementation(
      (media) =>
        ({
          matches: false,
          media,
          addEventListener: (_t: string, cb: EventListenerOrEventListenerObject) =>
            mediaListeners.push(cb as (event: MediaQueryListEvent) => void),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );

    const open = ref(true);
    const routePath = ref("/posts");
    const closeOnDesktop = ref(true);
    const onClose = vi.fn(() => (open.value = false));
    const afterClose = vi.fn();

    let api!: ReturnType<typeof useNavDrawer>;
    const mounted = mountComponent({
      setup() {
        api = useNavDrawer({
          open: () => open.value,
          close: onClose,
          routePath: () => routePath.value,
          closeOnDesktop: () => closeOnDesktop.value,
        });
        return () => h("div");
      },
    });
    await nextTick();

    api.requestClose(afterClose);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(afterClose).not.toHaveBeenCalled();
    const ev = new Event("closeAutoFocus", { cancelable: true });
    api.onCloseAutoFocus(ev);
    expect(afterClose).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);

    const immediate = vi.fn();
    api.requestClose(immediate);
    expect(immediate).toHaveBeenCalledTimes(1);

    open.value = true;
    onClose.mockClear();
    routePath.value = "/archives";
    await nextTick();
    expect(onClose).toHaveBeenCalledTimes(1);

    open.value = true;
    onClose.mockClear();
    closeOnDesktop.value = false;
    for (const fn of mediaListeners) fn({ matches: true } as MediaQueryListEvent);
    expect(onClose).not.toHaveBeenCalled();
    closeOnDesktop.value = true;
    for (const fn of mediaListeners) fn({ matches: true } as MediaQueryListEvent);
    expect(onClose).toHaveBeenCalledTimes(1);
    mounted.unmount();
  });
});
