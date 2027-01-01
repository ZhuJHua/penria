// @vitest-environment happy-dom
import * as rekaUi from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, ref } from "vue";
import { loadSfc, mountComponent } from "./test-sfc-harness";

function openDropdownTrigger(trigger: HTMLButtonElement) {
  trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

function selectDropdownItem(item: HTMLElement) {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  item.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("ActionMenu.vue (Reka DropdownMenu)", () => {
  it("teleports to body with non-modal DropdownMenu, Reka Tooltip on icon trigger, coarse touch targets, and item selection", async () => {
    const ActionMenu = loadSfc("ActionMenu.vue");
    const onDelete = vi.fn();
    const onPin = vi.fn();

    const mounted = mountComponent({
      render: () =>
        h(rekaUi.TooltipProvider, { delayDuration: 0 }, () =>
          h(ActionMenu, {
            label: "More actions",
            items: [
              { id: "pin", label: "Pin", keepOpen: true, onSelect: onPin },
              { id: "sep-1", type: "separator" },
              { id: "preview", label: "Preview", href: "/posts/hello", target: "_blank" },
              { id: "delete", label: "Delete", tone: "error", onSelect: onDelete },
            ],
          }),
        ),
    });
    await nextTick();

    const trigger = mounted.container.querySelector("button")!;
    expect(trigger.getAttribute("aria-label")).toBe("More actions");
    expect(trigger.getAttribute("data-tooltip")).toBeNull();
    expect(trigger.className).not.toContain("penria-css-tooltip");

    openDropdownTrigger(trigger);
    await nextTick();
    await nextTick();

    // Panel teleports directly to document.body with z-(--z-popover) without locking body scroll.
    expect(mounted.container.querySelector('[role="menu"]')).toBeNull();
    const menu = document.body.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menu.getAttribute("data-state")).toBe("open");
    expect(menu.className).toContain("z-(--z-popover)");
    expect(document.body.style.overflow).toBe("");

    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.className).toContain("pointer-coarse:min-h-11");
    }

    // Link item renders as <a> with target + safe rel.
    const linkItem = items[1] as HTMLAnchorElement;
    expect(linkItem.tagName).toBe("A");
    expect(linkItem.getAttribute("href")).toBe("/posts/hello");
    expect(linkItem.getAttribute("target")).toBe("_blank");
    expect(linkItem.getAttribute("rel")).toBe("noopener noreferrer");

    // keepOpen item invokes onSelect without closing the menu.
    selectDropdownItem(items[0]!);
    await nextTick();
    expect(onPin).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();

    // Regular item invokes onSelect and closes the menu.
    expect(items[2]!.getAttribute("data-tone")).toBe("error");
    selectDropdownItem(items[2]!);
    await nextTick();
    await nextTick();
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="menu"][data-state="open"]')).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    mounted.unmount();
  });

  it("supports button triggerVariant without icon tooltip", async () => {
    const ActionMenu = loadSfc("ActionMenu.vue");
    const mounted = mountComponent({
      render: () =>
        h(
          ActionMenu,
          {
            label: "Actions",
            triggerVariant: "button",
            items: [{ id: "edit", label: "Edit", onSelect: vi.fn() }],
          },
          { trigger: () => "Actions" },
        ),
    });
    await nextTick();

    const trigger = mounted.container.querySelector("button")!;
    openDropdownTrigger(trigger);
    await nextTick();
    await nextTick();

    const menu = document.body.querySelector<HTMLElement>('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(menu!.getAttribute("data-state")).toBe("open");
    expect(menu!.className).toContain("z-(--z-popover)");

    mounted.unmount();
  });
});

describe("Popover.vue (Reka Popover)", () => {
  it("teleports non-modal PopoverContent into body with z-(--z-popover) and closes via slot helper", async () => {
    const Popover = loadSfc("Popover.vue");
    const open = ref(false);

    const mounted = mountComponent({
      setup() {
        return () =>
          h(
            Popover,
            {
              open: open.value,
              "onUpdate:open": (v: boolean) => {
                open.value = v;
              },
            },
            {
              trigger: () => h("button", { type: "button", id: "pop-btn" }, "Open"),
              default: ({ close }: { close: () => void }) =>
                h("div", [
                  h("p", "Popover content"),
                  h("button", { type: "button", id: "pop-close", onClick: close }, "Done"),
                ]),
            },
          );
      },
    });
    await nextTick();

    const trigger = mounted.container.querySelector<HTMLButtonElement>("#pop-btn")!;
    trigger.click();
    await vi.waitFor(() => {
      expect(document.body.querySelector<HTMLElement>("[data-popover-content]")).not.toBeNull();
    });

    expect(open.value).toBe(true);
    const content = document.body.querySelector<HTMLElement>("[data-popover-content]")!;
    expect(content.className).toContain("z-(--z-popover)");
    expect(content.textContent).toContain("Popover content");

    const closeBtn = content.querySelector<HTMLButtonElement>("#pop-close")!;
    closeBtn.click();
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-popover-content]")).toBeNull();
    });
    expect(open.value).toBe(false);

    mounted.unmount();
  });
});
