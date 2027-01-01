// @vitest-environment happy-dom
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as internationalizedDate from "@internationalized/date";
import { TooltipProvider } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { parse as parseSfc } from "vue/compiler-sfc";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import Button from "./Button.vue";
import Checkbox from "./Checkbox.vue";
import DatePicker, {
  formatLocalDateString,
  isDateSegmentsIncomplete,
  parseLocalDateString,
} from "./DatePicker.vue";
import DateTimePicker, {
  formatLocalDateTimeString,
  parseLocalDateTimeString,
} from "./DateTimePicker.vue";
import EditorToolButton from "./EditorToolButton.vue";
import Field from "./Field.vue";
import FilePicker from "./FilePicker.vue";
import FilterTabs from "./FilterTabs.vue";
import type { ControlHandle } from "./field-utils";
import IconButton from "./IconButton.vue";
import Input from "./Input.vue";
import LocaleToggle from "./LocaleToggle.vue";
import NumberInput from "./NumberInput.vue";
import PasswordInput from "./PasswordInput.vue";
import RadioGroup from "./RadioGroup.vue";
import SearchInput from "./SearchInput.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select, { SELECT_EMPTY_SENTINEL } from "./Select.vue";
import Switch from "./Switch.vue";
import Textarea from "./Textarea.vue";
import ThemeToggle from "./ThemeToggle.vue";
import ToastViewport from "./ToastViewport.vue";
import Tooltip from "./Tooltip.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";
import { cn, tv } from "./tv";

function findComponentByName(
  vnode: {
    component?: {
      type: { __name?: string; name?: string };
      props: Record<string, unknown>;
      subTree: unknown;
    } | null;
    children?: unknown;
  } | null,
  targetName: string,
): { props: Record<string, unknown> } | null {
  if (!vnode) return null;
  const inst = vnode.component;
  if (inst) {
    const typeName = inst.type.__name ?? inst.type.name;
    if (typeName === targetName) return inst;
    const found = findComponentByName(inst.subTree as never, targetName);
    if (found) return found;
  }
  if (Array.isArray(vnode.children)) {
    for (const child of vnode.children) {
      if (child && typeof child === "object" && "type" in child) {
        const found = findComponentByName(child as never, targetName);
        if (found) return found;
      }
    }
  }
  return null;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("tailwind-variants/lite (tv + createCN) foundation & Button Primitive", () => {
  it("merges Penria custom theme tokens cleanly without clobbering font-size or border colors", () => {
    const sample = tv({
      base: "font-sans text-control text-ink font-ui-medium rounded-control border border-control-edge shadow-popover",
      variants: {
        tone: {
          default: "",
          error: "text-danger border-danger-accent",
        },
      },
    });

    const out = sample({ tone: "error", class: "rounded-none shadow-none" });
    expect(out).toContain("text-control");
    expect(out).toContain("text-danger");
    expect(out).not.toContain("text-ink");
    expect(out).toContain("font-ui-medium");
    expect(out).toContain("rounded-none");
    expect(out).not.toContain("rounded-control");
    expect(out).toContain("shadow-none");
    expect(out).not.toContain("shadow-popover");
    expect(out).toContain("border-danger-accent");
    expect(out).not.toContain("border-control-edge");

    expect(cn("px-2 text-meta", "px-4 text-secondary")).toBe("text-meta px-4 text-secondary");
  });

  it("supports strings, nested arrays, object dictionaries, numbers, falsy values, and custom classGroup conflict merging in cn()", () => {
    expect(
      cn("px-2", false, null, undefined, "", 0, ["py-1", ["gap-1", [false, "gap-2"]]], {
        "bg-paper": true,
        "bg-inset": false,
        "px-4": true,
      }),
    ).toBe("0 py-1 gap-2 bg-paper px-4");

    // Penria custom classGroups: font-size, rounded, font-weight, shadow
    expect(cn("text-meta text-ink", "text-control")).toBe("text-ink text-control");
    expect(cn("text-control", ["text-interface", { "text-secondary": true }])).toBe(
      "text-interface text-secondary",
    );
    expect(cn("rounded-control", { "rounded-panel": true })).toBe("rounded-panel");
    expect(cn(["rounded-panel", ["rounded-card"]])).toBe("rounded-card");
    expect(cn("font-ui-regular", ["font-ui-semibold"])).toBe("font-ui-semibold");
    expect(cn("font-ui-medium", { "font-reading-bold": true })).toBe("font-reading-bold");
    expect(cn("shadow-popover", "shadow-none")).toBe("shadow-none");
  });

  it("renders Button via Reka Primitive supporting default button, custom tag, asChild, and busy state", async () => {
    const mounted = mountComponent({
      render: () =>
        h("div", [
          h(Button, { id: "btn-primary", variant: "primary", busy: true }, () => "Saving"),
          h(Button, { id: "btn-link", as: "a", href: "/about", variant: "quiet" }, () => "About"),
          h(Button, { asChild: true, variant: "default" }, () =>
            h("a", { id: "btn-slot", href: "/rss" }, "RSS"),
          ),
        ]),
    });
    await nextTick();

    const primary = mounted.container.querySelector<HTMLButtonElement>("#btn-primary")!;
    expect(primary.tagName).toBe("BUTTON");
    expect(primary.disabled).toBe(true);
    expect(primary.getAttribute("aria-busy")).toBe("true");
    expect(primary.hasAttribute("data-busy")).toBe(true);

    const link = mounted.container.querySelector<HTMLAnchorElement>("#btn-link")!;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/about");
    expect(link.getAttribute("type")).toBeNull();

    const slotLink = mounted.container.querySelector<HTMLAnchorElement>("#btn-slot")!;
    expect(slotLink.tagName).toBe("A");
    expect(slotLink.className).toContain("rounded-control");

    mounted.unmount();
  });
});

describe("Field.vue & Reka FieldRoot automatic context wiring", () => {
  it("automatically wires id, required, aria-invalid, aria-describedby, and data-invalid across all form controls", async () => {
    const mounted = mountComponent({
      render: () =>
        h("div", [
          h(
            Field,
            {
              label: "Title",
              htmlFor: "f-input",
              hint: "Short title",
              error: "Title is required",
              required: true,
            },
            () => h(Input, { modelValue: "" }),
          ),
          h(
            Field,
            {
              label: "Visibility",
              htmlFor: "f-select",
              hint: "Who can view",
              error: "Select a visibility",
            },
            () =>
              h(Select, {
                modelValue: "public",
                options: [
                  { value: "public", label: "Public" },
                  { value: "private", label: "Private" },
                ],
              }),
          ),
          h(
            Field,
            {
              label: "Count",
              htmlFor: "f-number",
              hint: "1 to 50",
              error: "Out of range",
            },
            () => h(NumberInput, { modelValue: 99, min: 1, max: 50 }),
          ),
          h(
            Field,
            {
              label: "Publish Date",
              htmlFor: "f-date",
              hint: "Local date",
              error: "Invalid date",
            },
            () => h(DatePicker, { modelValue: "2026-05-15", locale: "en-US" }),
          ),
          h(
            Field,
            {
              label: "Schedule",
              htmlFor: "f-datetime",
              hint: "24h schedule",
              error: "Past timestamp",
            },
            () => h(DateTimePicker, { modelValue: "2026-05-15T18:30", locale: "en-US" }),
          ),
          h(Field, { label: "Accept", htmlFor: "f-check", error: "Must accept" }, () =>
            h(Checkbox, { modelValue: false }),
          ),
          h(Field, { label: "Enable", htmlFor: "f-switch", error: "Cannot enable" }, () =>
            h(Switch, { modelValue: false }),
          ),
          h(Field, { label: "Mode", error: "Choose mode" }, () =>
            h(RadioGroup, {
              modelValue: "a",
              options: [
                { value: "a", label: "Alpha" },
                { value: "b", label: "Beta" },
              ],
            }),
          ),
        ]),
    });
    await nextTick();
    await nextTick();

    // 1. Input
    const input = mounted.container.querySelector<HTMLInputElement>("#f-input")!;
    expect(input).not.toBeNull();
    expect(mounted.container.querySelector('label[for="f-input"]')).not.toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toContain("f-input-hint");
    expect(input.getAttribute("aria-describedby")).toContain("f-input-error");
    expect(input.hasAttribute("data-invalid")).toBe(true);
    expect(input.required).toBe(true);

    // 2. Select
    const selectTrigger = mounted.container.querySelector<HTMLButtonElement>("#f-select")!;
    expect(selectTrigger).not.toBeNull();
    expect(mounted.container.querySelector('label[for="f-select"]')).not.toBeNull();
    expect(selectTrigger.getAttribute("aria-invalid")).toBe("true");
    expect(selectTrigger.getAttribute("aria-describedby")).toContain("f-select-hint");
    expect(selectTrigger.getAttribute("aria-describedby")).toContain("f-select-error");
    expect(selectTrigger.hasAttribute("data-invalid")).toBe(true);

    // 3. NumberInput: ARIA strictly on inner <input>, while outer shell carries data-invalid.
    const numberInput = mounted.container.querySelector<HTMLInputElement>("#f-number")!;
    expect(numberInput).not.toBeNull();
    expect(numberInput.tagName).toBe("INPUT");
    expect(numberInput.getAttribute("aria-invalid")).toBe("true");
    expect(numberInput.getAttribute("aria-describedby")).toContain("f-number-hint");
    expect(numberInput.getAttribute("aria-describedby")).toContain("f-number-error");
    const numberShell = numberInput.closest<HTMLElement>("[data-control]")!;
    expect(numberShell.hasAttribute("data-invalid")).toBe(true);
    expect(numberShell.getAttribute("aria-invalid")).toBeNull();
    expect(numberShell.getAttribute("aria-describedby")).toBeNull();

    // 4. DatePicker
    const dateInput = mounted.container.querySelector<HTMLInputElement>("#f-date")!;
    expect(dateInput).not.toBeNull();
    const dateShell = dateInput.closest<HTMLElement>("[data-control]")!;
    const dateGroup = dateInput.closest<HTMLElement>('[role="group"]')!;
    expect(dateShell.hasAttribute("data-invalid")).toBe(true);
    expect(dateGroup.getAttribute("aria-invalid")).toBe("true");
    expect(dateGroup.getAttribute("aria-describedby")).toContain("f-date-hint");
    expect(dateGroup.getAttribute("aria-describedby")).toContain("f-date-error");

    // 5. DateTimePicker
    const dtInput = mounted.container.querySelector<HTMLInputElement>("#f-datetime")!;
    expect(dtInput).not.toBeNull();
    const dtShell = dtInput.closest<HTMLElement>("[data-control]")!;
    const dtGroup = dtInput.closest<HTMLElement>('[role="group"]')!;
    expect(dtShell.hasAttribute("data-invalid")).toBe(true);
    expect(dtGroup.getAttribute("aria-invalid")).toBe("true");
    expect(dtGroup.getAttribute("aria-describedby")).toContain("f-datetime-hint");
    expect(dtGroup.getAttribute("aria-describedby")).toContain("f-datetime-error");

    // 6. Checkbox
    const checkbox = mounted.container.querySelector<HTMLButtonElement>("#f-check")!;
    expect(checkbox.getAttribute("aria-invalid")).toBe("true");
    expect(checkbox.getAttribute("aria-describedby")).toContain("f-check-error");
    expect(checkbox.hasAttribute("data-invalid")).toBe(true);

    // 7. Switch
    const switchEl = mounted.container.querySelector<HTMLButtonElement>("#f-switch")!;
    expect(switchEl.getAttribute("aria-invalid")).toBe("true");
    expect(switchEl.getAttribute("aria-describedby")).toContain("f-switch-error");
    expect(switchEl.hasAttribute("data-invalid")).toBe(true);

    // 8. RadioGroup
    const radioGroup = mounted.container.querySelector<HTMLElement>('[role="radiogroup"]')!;
    expect(radioGroup.getAttribute("aria-invalid")).toBe("true");
    expect(radioGroup.getAttribute("aria-describedby")).toBeTruthy();
    expect(radioGroup.hasAttribute("data-invalid")).toBe(true);

    mounted.unmount();
  });

  it("matches generated FieldLabel for attribute with child control id in SSR when htmlFor is omitted", async () => {
    const ssrHtml = await renderSsr(
      defineComponent({
        render: () =>
          h("div", [
            h(Field, { label: "Display Name", required: true }, () =>
              h(Input, { modelValue: "Ada" }),
            ),
            h(Field, { label: "Role" }, () =>
              h(Select, {
                modelValue: "admin",
                options: [{ value: "admin", label: "Admin" }],
              }),
            ),
          ]),
      }),
    );

    const labels = [...ssrHtml.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]!);
    expect(labels).toHaveLength(2);
    for (const forId of labels) {
      expect(ssrHtml).toContain(`id="${forId}"`);
    }
    expect(ssrHtml).toContain('aria-hidden="true" class="ms-1">*</span>');

    const labellessHtml = await renderSsr(
      defineComponent({
        render: () => h(Field, { htmlFor: "orphan-input" }, () => h(Input, { modelValue: "" })),
      }),
    );
    expect(labellessHtml).not.toContain("<label");
  });
});

describe("FilterTabs.vue & SegmentedControl.vue (Reka ToggleGroup)", () => {
  it("prevents deselecting the active item and supports ToggleGroup roving keyboard navigation", async () => {
    const activeTab = ref("all");
    const activeSeg = ref("light");
    const tabUpdates: string[] = [];
    const segUpdates: string[] = [];

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", [
            h(FilterTabs, {
              groupId: "test-tabs",
              label: "Filter posts",
              modelValue: activeTab.value,
              options: [
                { value: "all", label: "All" },
                { value: "published", label: "Published" },
                { value: "draft", label: "Draft" },
              ],
              "onUpdate:modelValue": (v: string) => {
                tabUpdates.push(v);
                activeTab.value = v;
              },
            }),
            h(SegmentedControl, {
              groupId: "test-seg",
              label: "Theme",
              modelValue: activeSeg.value,
              options: [
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ],
              "onUpdate:modelValue": (v: string) => {
                segUpdates.push(v);
                activeSeg.value = v;
              },
            }),
          ]);
      },
    });
    await nextTick();

    const tabButtons = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>(
        '[data-ink-group="test-tabs"] button',
      ),
    ];
    expect(tabButtons).toHaveLength(3);
    expect(tabButtons[0]!.getAttribute("data-state")).toBe("on");
    expect(tabButtons[1]!.getAttribute("data-state")).toBe("off");

    // Clicking active tab does NOT deselect it.
    tabButtons[0]!.click();
    await nextTick();
    expect(tabUpdates).toEqual([]);
    expect(activeTab.value).toBe("all");

    // Clicking another tab switches cleanly.
    tabButtons[1]!.click();
    await nextTick();
    expect(tabUpdates).toEqual(["published"]);
    expect(tabButtons[1]!.getAttribute("data-state")).toBe("on");

    // Roving ArrowRight moves focus across ToggleGroup items.
    tabButtons[1]!.focus();
    tabButtons[1]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await nextTick();
    expect(document.activeElement).toBe(tabButtons[2]);

    const segButtons = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>(
        '[data-ink-group="test-seg"] button',
      ),
    ];
    expect(segButtons[0]!.getAttribute("data-state")).toBe("on");
    segButtons[0]!.click();
    await nextTick();
    expect(segUpdates).toEqual([]);
    segButtons[1]!.click();
    await nextTick();
    expect(segUpdates).toEqual(["dark"]);

    mounted.unmount();
  });
});

describe("Select.vue", () => {
  const options = [
    { value: "public", label: "Public" },
    { value: "private", label: "Private" },
  ] as const;

  it("renders selected label and emptyLabel synchronously during SSR with id on trigger", async () => {
    const htmlSelected = await renderSsr(
      defineComponent({
        render: () => h(Select, { id: "edit-visibility", modelValue: "private", options }),
      }),
    );
    expect(htmlSelected).toContain('id="edit-visibility"');
    expect(htmlSelected).toContain("Private");

    const htmlEmpty = await renderSsr(
      defineComponent({
        render: () =>
          h(Select, {
            id: "edit-category",
            modelValue: null,
            emptyLabel: "Uncategorized",
            options,
          }),
      }),
    );
    expect(htmlEmpty).toContain('id="edit-category"');
    expect(htmlEmpty).toContain("Uncategorized");
    expect(htmlEmpty).not.toContain("__penria_empty_option__");
  });

  it("maps empty sentinel back to null or '' without leaking sentinel and keeps bodyLock disabled", async () => {
    expect(SELECT_EMPTY_SENTINEL).toBeTruthy();

    const emittedNull: unknown[] = [];
    const emittedEmpty: unknown[] = [];

    const m1 = mountComponent({
      render: () =>
        h(Select, {
          id: "sel-null",
          modelValue: "public",
          emptyLabel: "All",
          options,
          "onUpdate:modelValue": (v: unknown) => emittedNull.push(v),
        }),
    });
    await nextTick();
    const trigger1 = m1.container.querySelector<HTMLButtonElement>("#sel-null")!;
    trigger1.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    await nextTick();
    await nextTick();

    const root1 = m1.app._instance!.subTree.component!.subTree.component!;
    expect(root1.props.modelValue).toBe("public");
    root1.emit("update:modelValue", SELECT_EMPTY_SENTINEL);
    root1.emit("update:modelValue", "private");
    expect(emittedNull).toEqual([null, "private"]);

    const content1 = findComponentByName(m1.app._instance!.subTree as never, "SelectContent");
    expect(content1?.props.position).toBe("popper");
    expect(content1?.props.bodyLock).toBe(false);
    expect(document.body.style.overflow).toBe("");
    m1.unmount();

    const m2 = mountComponent({
      render: () =>
        h(Select, {
          modelValue: "",
          emptyLabel: "All",
          emptyValue: "",
          options,
          "onUpdate:modelValue": (v: unknown) => emittedEmpty.push(v),
        }),
    });
    const root2 = m2.app._instance!.subTree.component!.subTree.component!;
    expect(root2.props.modelValue).toBe(SELECT_EMPTY_SENTINEL);
    root2.emit("update:modelValue", SELECT_EMPTY_SENTINEL);
    expect(emittedEmpty).toEqual([""]);
    m2.unmount();
  });
});

describe("NumberInput.vue", () => {
  it("clamps bounds, supports negative integers, disables wheel change, and provides localized stepper aria-labels", async () => {
    const emitted: Array<number | null> = [];

    const mounted = mountComponent({
      render: () =>
        h(NumberInput, {
          id: "posts-per-page",
          modelValue: -5,
          min: -10,
          max: 10,
          "onUpdate:modelValue": (val: number | null) => emitted.push(val),
        }),
    });
    await nextTick();

    const siteStore = useSiteStore();
    siteStore.setLocale("zh-CN");
    await nextTick();

    const buttons = [...mounted.container.querySelectorAll("button")];
    expect(buttons[0]!.getAttribute("aria-label")).toBe("减少");
    expect(buttons[1]!.getAttribute("aria-label")).toBe("增加");

    siteStore.setLocale("en");
    await nextTick();
    expect(buttons[0]!.getAttribute("aria-label")).toBe("Decrease");
    expect(buttons[1]!.getAttribute("aria-label")).toBe("Increase");

    const numComp = mounted.app._instance!.subTree.component!;
    const rootComp = numComp.subTree.component!;
    expect(rootComp.props.disableWheelChange).toBe(true);

    rootComp.emit("update:modelValue", Number.NaN);
    rootComp.emit("update:modelValue", undefined);
    rootComp.emit("update:modelValue", -25);
    rootComp.emit("update:modelValue", 42);
    rootComp.emit("update:modelValue", -3);
    expect(emitted).toEqual([null, null, -10, 10, -3]);

    mounted.unmount();
  });
});

describe("Calendar.vue, DatePicker.vue, and DateTimePicker.vue", () => {
  it("parses and formats local YYYY-MM-DD and YYYY-MM-DDTHH:mm values strictly without UTC shift", () => {
    expect(formatLocalDateString(parseLocalDateString("2026-05-15"))).toBe("2026-05-15");
    expect(formatLocalDateString(parseLocalDateString("2024-02-29"))).toBe("2024-02-29");
    expect(parseLocalDateString("2026-02-29")).toBeUndefined();
    expect(parseLocalDateString("2026-05-15T12:00")).toBeUndefined();

    expect(
      isDateSegmentsIncomplete([
        { part: "year", value: "2026" },
        { part: "literal", value: "-" },
        { part: "month", value: "mm" },
      ]),
    ).toBe(true);
    expect(
      isDateSegmentsIncomplete([
        { part: "year", value: "2026" },
        { part: "literal", value: "-" },
        { part: "month", value: "05" },
      ]),
    ).toBe(false);

    const lateNight = parseLocalDateTimeString("2026-12-31T23:59");
    expect(lateNight).toBeInstanceOf(internationalizedDate.CalendarDateTime);
    expect(formatLocalDateTimeString(lateNight)).toBe("2026-12-31T23:59");
    expect(parseLocalDateTimeString("2026-05-15T24:00")).toBeUndefined();
    expect(parseLocalDateTimeString("2026-05-15")).toBeUndefined();
  });

  it("localizes calendar & clear button aria-labels, clears & restores focus, and keeps narrow-width DateTimePicker non-overlapping", async () => {
    const dpValue = ref("2026-05-15");
    const dtpValue = ref("2026-12-31T14:30");

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", [
            h(DatePicker, {
              id: "dp-loc",
              modelValue: dpValue.value,
              "onUpdate:modelValue": (v: string) => {
                dpValue.value = v;
              },
            }),
            h(DateTimePicker, {
              id: "dtp-loc",
              modelValue: dtpValue.value,
              "onUpdate:modelValue": (v: string) => {
                dtpValue.value = v;
              },
            }),
          ]);
      },
    });
    await nextTick();

    const siteStore = useSiteStore();
    siteStore.setLocale("zh-CN");
    await nextTick();

    expect(mounted.container.querySelectorAll('[aria-label="打开日历"]')).toHaveLength(2);
    expect(mounted.container.querySelectorAll('[aria-label="清空"]')).toHaveLength(2);

    siteStore.setLocale("en");
    await nextTick();
    expect(mounted.container.querySelectorAll('[aria-label="Open calendar"]')).toHaveLength(2);
    expect(mounted.container.querySelectorAll('[aria-label="Clear"]')).toHaveLength(2);

    const shells = [...mounted.container.querySelectorAll<HTMLElement>("[data-date-shell]")];
    expect(shells).toHaveLength(2);
    const dtGroup = shells[1]!.querySelector<HTMLElement>('[role="group"]')!;
    expect(dtGroup.className).toContain("overflow-x-auto");
    expect(dtGroup.className).toContain("min-w-0");

    // Clear resets value and focuses first [data-date-segment].
    const dpClear = shells[0]!.querySelector<HTMLButtonElement>('[aria-label="Clear"]')!;
    dpClear.click();
    await nextTick();
    await nextTick();
    expect(dpValue.value).toBe("");
    expect(document.activeElement).toBe(shells[0]!.querySelector("[data-date-segment]"));

    mounted.unmount();
  });

  it("commits DateTimePicker popover 24h inputs eagerly on @input, clamps min/max, and resyncs DOM on blur", async () => {
    const model = ref("2026-05-15T18:30");
    const mounted = mountComponent({
      setup() {
        return () =>
          h(DateTimePicker, {
            modelValue: model.value,
            min: "2026-05-15T01:15",
            max: "2026-05-15T23:45",
            locale: "en-US",
            openCalendarLabel: "Open calendar",
            "onUpdate:modelValue": (v: string) => {
              model.value = v;
            },
          });
      },
    });
    await nextTick();

    const trigger = mounted.container.querySelector<HTMLButtonElement>(
      '[aria-label="Open calendar"]',
    )!;
    trigger.click();
    await vi.waitFor(() => {
      expect(document.body.querySelector("[data-popover-content]")).not.toBeNull();
    });

    const hourInput = document.body.querySelector<HTMLInputElement>('[aria-label="Hour"]')!;
    const minuteInput = document.body.querySelector<HTMLInputElement>('[aria-label="Minute"]')!;
    expect(hourInput.value).toBe("18");
    expect(minuteInput.value).toBe("30");

    hourInput.value = "1";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(model.value).toBe("2026-05-15T01:30");
    expect(hourInput.value).toBe("1");

    hourInput.value = "7";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    hourInput.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(model.value).toBe("2026-05-15T07:30");
    expect(hourInput.value).toBe("07");

    minuteInput.value = "59";
    minuteInput.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    expect(model.value).toBe("2026-05-15T07:59");

    hourInput.value = "25";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    hourInput.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(model.value).toBe("2026-05-15T23:45");
    expect(hourInput.value).toBe("23");

    mounted.unmount();
  });
});

describe("Reka Tooltips, IconButton, EditorToolButton, Toggles, and Controls", () => {
  it("uses canonical Reka Tooltip on IconButton, ThemeToggle, LocaleToggle, and EditorToolButton without CSS tooltips", async () => {
    const mounted = mountComponent({
      render: () =>
        h(TooltipProvider, { delayDuration: 0, skipDelayDuration: 300 }, () =>
          h("div", [
            h(IconButton, { id: "ib-default", label: "Search", shortcut: "⌘K" }, () => "S"),
            h(IconButton, { id: "ib-off", label: "Muted", tooltip: false }, () => "M"),
            h(ThemeToggle, { id: "tt-1" }),
            h(LocaleToggle, { id: "lt-1" }),
            h(EditorToolButton, { id: "etb-plain", label: "Undo" }, () => "U"),
            h(
              EditorToolButton,
              { id: "etb-shortcut", label: "Bold", shortcut: "⌘B", pressed: true },
              () => "B",
            ),
          ]),
        ),
    });
    await nextTick();

    const defaultBtn = mounted.container.querySelector<HTMLButtonElement>("#ib-default")!;
    const mutedBtn = mounted.container.querySelector<HTMLButtonElement>("#ib-off")!;
    const themeBtn = mounted.container.querySelector<HTMLButtonElement>("#tt-1")!;
    const localeBtn = mounted.container.querySelector<HTMLButtonElement>("#lt-1")!;
    const undoBtn = mounted.container.querySelector<HTMLButtonElement>("#etb-plain")!;
    const boldBtn = mounted.container.querySelector<HTMLButtonElement>("#etb-shortcut")!;

    for (const btn of [defaultBtn, mutedBtn, themeBtn, localeBtn, undoBtn, boldBtn]) {
      expect(btn.getAttribute("data-tooltip")).toBeNull();
      expect(btn.className).not.toContain("penria-css-tooltip");
    }

    // With root TooltipProvider present, TooltipProviderBoundary skips mounting nested TooltipProviders.
    const boundary = findComponentByName(
      mounted.app._instance!.subTree as never,
      "PenriaTooltipProviderBoundary",
    );
    expect(boundary).not.toBeNull();
    expect(findComponentByName(boundary as never, "TooltipProvider")).toBeNull();

    // Focusing IconButton opens Reka Tooltip in document.body with z-(--z-popover) and shortcut Kbd.
    defaultBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      const tip = document.body.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
      expect(tip).not.toBeNull();
      expect(tip!.className).toContain("z-(--z-popover)");
      expect(tip!.textContent).toContain("Search");
      expect(tip!.textContent).toContain("⌘K");
    });
    defaultBtn.dispatchEvent(new FocusEvent("blur"));
    await nextTick();

    // Focusing EditorToolButton with identical label & tooltip does not duplicate aria-describedby.
    undoBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
    });
    expect(undoBtn.getAttribute("aria-label")).toBe("Undo");
    expect(undoBtn.getAttribute("aria-describedby")).toBeNull();
    undoBtn.dispatchEvent(new FocusEvent("blur"));
    await nextTick();

    // Focusing Bold (with shortcut) attaches aria-describedby pointing ONLY to shortcut text "⌘B".
    boldBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(boldBtn.getAttribute("aria-describedby")).toBeTruthy();
    });
    const describedId = boldBtn.getAttribute("aria-describedby")!;
    expect(document.getElementById(describedId)?.textContent).toBe("⌘B");

    // EditorToolButton still prevents mousedown default to preserve editor selection.
    const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    boldBtn.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);

    boldBtn.dispatchEvent(new FocusEvent("blur"));
    await nextTick();
    mounted.unmount();
  });

  it("mounts fallback TooltipProvider cleanly when Tooltip is rendered standalone without app.vue root provider", async () => {
    const mounted = mountComponent({
      render: () =>
        h(Tooltip, { content: "Standalone tip", delay: 0 }, () =>
          h("button", { id: "standalone-tip-btn", type: "button" }, "Hover me"),
        ),
    });
    await nextTick();

    const btn = mounted.container.querySelector<HTMLButtonElement>("#standalone-tip-btn")!;
    btn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
        "Standalone tip",
      );
    });

    mounted.unmount();
  });

  it("exposes ControlHandle on Input, Textarea, PasswordInput, SearchInput, FilePicker, IconButton, EditorToolButton", async () => {
    const inputHandle = ref<ControlHandle<HTMLInputElement> | null>(null);
    const textareaHandle = ref<ControlHandle<HTMLTextAreaElement> | null>(null);
    const passwordHandle = ref<ControlHandle<HTMLInputElement> | null>(null);
    const searchHandle = ref<ControlHandle<HTMLInputElement> | null>(null);
    const fileHandle = ref<
      (ControlHandle<HTMLInputElement> & { open(): void; reset(): void }) | null
    >(null);
    const iconBtnHandle = ref<ControlHandle<HTMLButtonElement> | null>(null);
    const editorBtnHandle = ref<ControlHandle<HTMLButtonElement> | null>(null);

    const searchValue = ref("penria");
    const cleared = vi.fn();

    const mounted = mountComponent({
      setup() {
        return () =>
          h("div", [
            h(Input, { ref: inputHandle, id: "in-1", modelValue: "hello" }),
            h(Textarea, { ref: textareaHandle, id: "ta-1", modelValue: "body", autosize: true }),
            h(PasswordInput, { ref: passwordHandle, id: "pw-1", modelValue: "secret" }),
            h(SearchInput, {
              ref: searchHandle,
              id: "sr-1",
              modelValue: searchValue.value,
              "onUpdate:modelValue": (v: string) => {
                searchValue.value = v;
              },
              onClear: cleared,
            }),
            h(FilePicker, { ref: fileHandle, label: "Upload" }),
            h(IconButton, { ref: iconBtnHandle, label: "Close panel" }, () => "x"),
            h(EditorToolButton, { ref: editorBtnHandle, label: "Bold", pressed: true }, () => "B"),
          ]);
      },
    });
    await nextTick();

    expect(inputHandle.value?.element).toBe(mounted.container.querySelector("#in-1"));
    expect(textareaHandle.value?.element).toBe(mounted.container.querySelector("#ta-1"));
    expect(iconBtnHandle.value?.element?.getAttribute("aria-label")).toBe("Close panel");

    // PasswordInput toggles type in-place without recreating <input>.
    const pwBefore = passwordHandle.value!.element!;
    expect(pwBefore.type).toBe("password");
    pwBefore.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(passwordHandle.value!.element).toBe(pwBefore);
    expect(pwBefore.type).toBe("text");

    // SearchInput clear button clears value, emits clear, and focuses input.
    const srInput = searchHandle.value!.element!;
    srInput.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(searchValue.value).toBe("");
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(srInput);

    // FilePicker open() delegates to hidden input click and focuses visible button.
    const fileClickSpy = vi.spyOn(fileHandle.value!.element!, "click");
    fileHandle.value!.open();
    expect(fileClickSpy).toHaveBeenCalledTimes(1);
    expect(fileHandle.value!.element!.getAttribute("aria-hidden")).toBe("true");
    fileHandle.value!.focus();
    expect(document.activeElement?.tagName).toBe("BUTTON");

    mounted.unmount();
  });

  it("renders Reka ToastViewport reactive to useToastStore with semantic --z-toast elevation", async () => {
    vi.useFakeTimers();

    const mounted = mountComponent({ render: () => h(ToastViewport) });
    const store = useToastStore();
    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    expect(viewport).not.toBeNull();
    expect(viewport.className).toContain("z-(--z-toast)");

    store.toast("Saved manuscript", "success");
    await nextTick();
    await nextTick();
    const successItem = viewport.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(successItem).not.toBeNull();
    expect(successItem.getAttribute("role")).toBe("status");
    expect(successItem.getAttribute("aria-live")).toBe("polite");
    expect(successItem.textContent).toContain("Saved manuscript");
    expect(successItem.querySelector("button")).toBeNull();

    store.toast("Publish failed", "error");
    await nextTick();
    await nextTick();
    const errorItem = viewport.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(errorItem.getAttribute("role")).toBe("alert");
    expect(errorItem.getAttribute("aria-live")).toBe("assertive");
    const dismissBtn = errorItem.querySelector<HTMLButtonElement>("button")!;
    dismissBtn.click();
    await nextTick();
    expect(store.toastItem?.leaving).toBe(true);
    vi.advanceTimersByTime(160);
    await nextTick();
    expect(store.toastItem).toBeNull();
    expect(viewport.querySelector("[data-toast-item]")).toBeNull();

    mounted.unmount();
  });

  it("enforces canonical Reka UI + tv architecture with zero legacy glue, unused Popover.vue, or inline defineComponent in setup", () => {
    const uiDir = import.meta.dirname;
    const appDir = resolve(uiDir, "../..");
    const files = readdirSync(uiDir).filter((f) => f.endsWith(".vue") || f.endsWith(".ts"));

    // Canonical files exist; unused Popover.vue and legacy glue files stay deleted.
    expect(existsSync(resolve(uiDir, "tv.ts"))).toBe(true);
    expect(existsSync(resolve(uiDir, "Popover.vue"))).toBe(false);
    expect(existsSync(resolve(appDir, "assets/css/controls.css"))).toBe(false);
    expect(existsSync(resolve(appDir, "assets/css/overlays.css"))).toBe(false);
    expect(existsSync(resolve(appDir, "composables/useOverlayTarget.ts"))).toBe(false);
    expect(existsSync(resolve(appDir, "composables/useLayeredDialog.ts"))).toBe(false);
    expect(existsSync(resolve(appDir, "composables/useMenuDrawer.ts"))).toBe(false);

    const allowedDateImports = new Set([
      "Calendar.vue",
      "DatePicker.vue",
      "DateTimePicker.vue",
      "DateFieldShell.vue",
      "date-field-shared.ts",
    ]);

    for (const file of files) {
      if (file.endsWith(".test.ts") || file === "test-sfc-harness.ts") continue;
      const content = readFileSync(resolve(uiDir, file), "utf8");

      expect(
        content.includes("PENRIA_FIELD_KEY"),
        `${file} must not reference PENRIA_FIELD_KEY`,
      ).toBe(false);
      expect(
        content.includes("fieldContext.fieldId.value ="),
        `${file} must not mutate Reka fieldContext.fieldId`,
      ).toBe(false);
      expect(
        content.includes("useOverlayTarget"),
        `${file} must not reference useOverlayTarget`,
      ).toBe(false);
      expect(
        content.includes("useLayeredDialog"),
        `${file} must not reference useLayeredDialog`,
      ).toBe(false);
      expect(
        content.includes("penria-css-tooltip"),
        `${file} must not use penria-css-tooltip`,
      ).toBe(false);
      expect(
        content.includes("penria-control"),
        `${file} must not use legacy penria-control CSS`,
      ).toBe(false);
      expect(content.includes("penria-btn"), `${file} must not use legacy penria-btn CSS`).toBe(
        false,
      );
      expect(
        content.includes("penria-overlay-panel"),
        `${file} must not use legacy penria-overlay-panel CSS`,
      ).toBe(false);
      expect(content.includes("fakeProps"), `${file} must not contain fakeProps`).toBe(false);
      expect(content.includes("<dialog"), `${file} must not render raw <dialog>`).toBe(false);

      if (file.endsWith(".vue")) {
        const scriptSetup = parseSfc(content).descriptor.scriptSetup?.content ?? "";
        expect(
          /\bdefineComponent\s*\(/.test(scriptSetup),
          `${file} must not call defineComponent inside <script setup>`,
        ).toBe(false);
      }

      if (content.includes("@internationalized/date")) {
        expect(
          allowedDateImports.has(file),
          `${file} must not import @internationalized/date`,
        ).toBe(true);
      }
    }

    // Coarse-pointer touch target rules on SegmentedControl, FilterTabs, Select, and ActionMenu.
    for (const name of ["SegmentedControl.vue", "FilterTabs.vue", "Select.vue", "ActionMenu.vue"]) {
      const src = readFileSync(resolve(uiDir, name), "utf8");
      expect(
        src.includes("pointer-coarse:min-h-11"),
        `${name} must apply pointer-coarse:min-h-11`,
      ).toBe(true);
    }
  });
});
