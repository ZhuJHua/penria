// @vitest-environment happy-dom
import { TooltipProvider } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("ActionMenu.vue (Reka DropdownMenu)", () => {
  it("teleports to body with non-modal DropdownMenu, Reka Tooltip on icon trigger, coarse touch targets, and item selection", async () => {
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
