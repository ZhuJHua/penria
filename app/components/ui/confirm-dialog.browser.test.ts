import { createPinia } from "pinia";
import { ConfigProvider } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { type App, createApp, h } from "vue";
import { useLeaveConfirm } from "~/composables/useLeaveConfirm";
import ConfirmDialog from "./ConfirmDialog.vue";

describe("ConfirmDialog browser input", () => {
  let app: App;
  let host: HTMLDivElement;
  let events: string[];
  let leave: ReturnType<typeof useLeaveConfirm>;

  const openDialog = async () => {
    events = [];
    const pending = leave.requestConfirm();
    await expect.poll(() => document.activeElement?.hasAttribute("data-confirm-cancel")).toBe(true);
    return { pending };
  };

  const expectSettled = async (pending: Promise<boolean>, result: boolean, expected: string[]) => {
    await expect(pending).resolves.toBe(result);
    await expect.poll(() => document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(events).toEqual(expected);
  };

  const emit = (event: "confirm" | "close", settle: () => void) => () => {
    events.push(event);
    settle();
  };

  beforeEach(() => {
    host = document.body.appendChild(document.createElement("div"));
    leave = useLeaveConfirm();
    app = createApp(() =>
      h(ConfigProvider, null, () =>
        h(ConfirmDialog, {
          open: leave.confirmOpen.value,
          title: "Leave editor?",
          message: "Unsaved changes will be lost.",
          destructive: true,
          onConfirm: emit("confirm", leave.confirmLeave),
          onClose: emit("close", leave.cancelLeave),
        }),
      ),
    );
    app.use(createPinia()).mount(host);
  });

  afterEach(() => {
    app.unmount();
    host.remove();
  });

  it("emits only ['confirm'] and resolves true on real click", async () => {
    const { pending } = await openDialog();
    await userEvent.click(document.querySelector("[data-confirm-action]")!);
    await expectSettled(pending, true, ["confirm"]);
  });

  it("moves focus with Tab, emits only ['confirm'], and resolves true on Enter", async () => {
    const { pending } = await openDialog();
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).toBe(document.querySelector("[data-confirm-action]"));
    await userEvent.keyboard("{Enter}");
    await expectSettled(pending, true, ["confirm"]);
  });

  it("emits ['close'] and resolves false on Cancel click and Escape", async () => {
    const fromClick = await openDialog();
    await userEvent.click(document.querySelector("[data-confirm-cancel]")!);
    await expectSettled(fromClick.pending, false, ["close"]);
    const fromEscape = await openDialog();
    await userEvent.keyboard("{Escape}");
    await expectSettled(fromEscape.pending, false, ["close"]);
  });
});
