// @vitest-environment happy-dom
import { TooltipProvider } from "reka-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { h, nextTick } from "vue";
import ActionMenu from "./ActionMenu.vue";
import { mountComponent } from "./test-sfc-harness";

function openDropdownTrigger(trigger: HTMLButtonElement) {
  trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
  trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

function selectDropdownItem(item: HTMLElement) {
  item.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  item.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("ActionMenu.vue", () => {
  it("opens DropdownMenu portal, renders links, supports keepOpen items, and closes on selection", async () => {
    const onDelete = vi.fn();
    const onPin = vi.fn();

    const mounted = mountComponent({
      render: () =>
        h(TooltipProvider, { delayDuration: 0 }, () =>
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
    openDropdownTrigger(trigger);
    await nextTick();
    await nextTick();

    const menu = document.body.querySelector<HTMLElement>('[role="menu"]')!;
    expect(menu).not.toBeNull();
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items).toHaveLength(3);

    const linkItem = items[1] as HTMLAnchorElement;
    expect(linkItem.tagName).toBe("A");
    expect(linkItem.getAttribute("href")).toBe("/posts/hello");
    expect(linkItem.getAttribute("rel")).toBe("noopener noreferrer");

    selectDropdownItem(items[0]!);
    await nextTick();
    expect(onPin).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();

    selectDropdownItem(items[2]!);
    await nextTick();
    await nextTick();
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="menu"][data-state="open"]')).toBeNull();
    mounted.unmount();
  });

  it("supports custom button triggerVariant", async () => {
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

    openDropdownTrigger(mounted.container.querySelector("button")!);
    await nextTick();
    await nextTick();
    expect(document.body.querySelector('[role="menu"]')?.getAttribute("data-state")).toBe("open");
    mounted.unmount();
  });
});
