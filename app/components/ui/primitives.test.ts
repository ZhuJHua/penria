// @vitest-environment happy-dom
import * as internationalizedDate from "@internationalized/date";
import { TooltipProvider } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import Button from "./Button.vue";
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
import FilePicker from "./FilePicker.vue";
import FilterTabs from "./FilterTabs.vue";
import type { ControlHandle } from "./field-utils";
import IconButton from "./IconButton.vue";
import Input from "./Input.vue";
import LocaleToggle from "./LocaleToggle.vue";
import NumberInput from "./NumberInput.vue";
import PasswordInput from "./PasswordInput.vue";
import SearchInput from "./SearchInput.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select, { SELECT_EMPTY_SENTINEL } from "./Select.vue";
import Textarea from "./Textarea.vue";
import ThemeToggle from "./ThemeToggle.vue";
import ToastViewport from "./ToastViewport.vue";
import Tooltip from "./Tooltip.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";
import { cn, tv } from "./tv";

const VISIBILITY_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
] as const;
const SEGMENT_OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
] as const;

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("tv, cn, Button, FilterTabs, and SegmentedControl", () => {
  it("merges Penria custom theme tokens and renders Button variants (busy, custom tag, asChild)", async () => {
    const sample = tv({
      base: "font-sans text-control text-ink font-ui-medium rounded-control border border-control-edge shadow-popover",
      variants: { tone: { default: "", error: "text-danger border-danger-accent" } },
    });
    const out = sample({ tone: "error", class: "rounded-none shadow-none" });
    for (const token of ["text-control", "text-danger", "rounded-none", "border-danger-accent"]) {
      expect(out).toContain(token);
    }
    for (const replaced of ["text-ink", "rounded-control", "shadow-popover", "border-control-edge"])
      expect(out).not.toContain(replaced);

    expect(cn("text-meta text-ink", "text-control")).toBe("text-ink text-control");
    expect(cn("rounded-control", ["rounded-panel", ["rounded-card"]])).toBe("rounded-card");
    expect(cn("font-ui-regular", { "font-reading-bold": true })).toBe("font-reading-bold");

    const mounted = mountComponent({
      render: () =>
        h("div", [
          h(Button, { id: "btn-primary", variant: "primary", busy: true }, () => "Saving"),
          h(Button, { id: "btn-link", as: "a", href: "/about", variant: "quiet" }, () => "About"),
          h(Button, { asChild: true }, () => h("a", { id: "btn-slot", href: "/rss" }, "RSS")),
        ]),
    });
    await nextTick();

    const primary = mounted.container.querySelector<HTMLButtonElement>("#btn-primary")!;
    expect(primary.disabled).toBe(true);
    expect(primary.getAttribute("aria-busy")).toBe("true");
    expect(primary.hasAttribute("data-busy")).toBe(true);

    const link = mounted.container.querySelector<HTMLAnchorElement>("#btn-link")!;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("type")).toBeNull();
    expect(mounted.container.querySelector("#btn-slot")?.className).toContain("rounded-control");
    mounted.unmount();
  });

  it("prevents deselecting active ToggleGroup items and supports roving keyboard navigation", async () => {
    const activeTab = ref("a");
    const activeSeg = ref("a");
    const tabUpdates: string[] = [];
    const segUpdates: string[] = [];

    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(FilterTabs, {
            groupId: "test-tabs",
            label: "Filter",
            modelValue: activeTab.value,
            options: SEGMENT_OPTIONS,
            "onUpdate:modelValue": (v: string) => {
              tabUpdates.push(v);
              activeTab.value = v;
            },
          }),
          h(SegmentedControl, {
            groupId: "test-seg",
            label: "Mode",
            modelValue: activeSeg.value,
            options: SEGMENT_OPTIONS,
            "onUpdate:modelValue": (v: string) => {
              segUpdates.push(v);
              activeSeg.value = v;
            },
          }),
        ]),
    });
    await nextTick();

    const tabBtns = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>(
        '[data-ink-group="test-tabs"] button',
      ),
    ];
    tabBtns[0]!.click();
    await nextTick();
    expect(tabUpdates).toEqual([]);

    tabBtns[1]!.click();
    await nextTick();
    expect(tabUpdates).toEqual(["b"]);
    tabBtns[1]!.focus();
    tabBtns[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await nextTick();
    expect(document.activeElement).toBe(tabBtns[2]);

    const segBtns = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>(
        '[data-ink-group="test-seg"] button',
      ),
    ];
    segBtns[0]!.click();
    await nextTick();
    expect(segUpdates).toEqual([]);
    segBtns[1]!.click();
    await nextTick();
    expect(segUpdates).toEqual(["b"]);
    mounted.unmount();
  });
});

describe("Select, NumberInput, DatePicker, and DateTimePicker", () => {
  it("renders Select synchronously in SSR and maps empty sentinel to null or '' without body scroll lock", async () => {
    const htmlEmpty = await renderSsr(
      defineComponent({
        render: () =>
          h(Select, {
            id: "edit-category",
            modelValue: null,
            emptyLabel: "Uncategorized",
            options: VISIBILITY_OPTIONS,
          }),
      }),
    );
    expect(htmlEmpty).toContain('id="edit-category"');
    expect(htmlEmpty).toContain("Uncategorized");
    expect(htmlEmpty).not.toContain(SELECT_EMPTY_SENTINEL);

    const emptyValue = ref<null | "">(null);
    const emitted: unknown[] = [];
    const mounted = mountComponent({
      setup: () => () =>
        h(Select, {
          id: "sel-1",
          modelValue: "public",
          emptyLabel: "All",
          emptyValue: emptyValue.value,
          options: VISIBILITY_OPTIONS,
          "onUpdate:modelValue": (v: unknown) => emitted.push(v),
        }),
    });
    await nextTick();

    for (const expected of [null, ""] as const) {
      emptyValue.value = expected;
      await nextTick();
      mounted.container
        .querySelector<HTMLButtonElement>("#sel-1")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await vi.waitFor(() => expect(document.body.querySelector('[role="option"]')).not.toBeNull());
      expect(document.body.style.overflow).toBe("");
      document.body
        .querySelector<HTMLElement>('[role="option"]')!
        .dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      await nextTick();
    }
    expect(emitted).toEqual([null, ""]);
    mounted.unmount();
  });

  it("clamps NumberInput bounds, supports negative values, ignores wheel events, and localizes steppers", async () => {
    const model = ref<number | null>(-5);
    const emitted: Array<number | null> = [];
    const mounted = mountComponent({
      setup: () => () =>
        h(NumberInput, {
          id: "posts-per-page",
          modelValue: model.value,
          min: -10,
          max: 10,
          "onUpdate:modelValue": (val: number | null) => {
            emitted.push(val);
            model.value = val;
          },
        }),
    });
    await nextTick();

    const siteStore = useSiteStore();
    siteStore.setLocale("zh-CN");
    await nextTick();
    const buttons = [...mounted.container.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["减少", "增加"]);

    siteStore.setLocale("en");
    await nextTick();
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Decrease", "Increase"]);

    const input = mounted.container.querySelector<HTMLInputElement>("#posts-per-page")!;
    input.focus();
    input.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
    await nextTick();
    expect(emitted).toEqual([]);

    for (const raw of ["", "-25", "42", "-3"]) {
      input.value = raw;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      input.dispatchEvent(new FocusEvent("blur"));
      await nextTick();
    }
    expect(emitted).toEqual([null, -10, 10, -3]);
    mounted.unmount();
  });

  it("parses/formats local dates without UTC shift and handles clear focus + 24h popover min/max clamping", async () => {
    expect(formatLocalDateString(parseLocalDateString("2024-02-29"))).toBe("2024-02-29");
    expect(parseLocalDateString("2026-02-29")).toBeUndefined();
    expect(parseLocalDateString("2026-05-15T12:00")).toBeUndefined();
    const seg = (part: string, value: string) => ({ part, value });
    expect(isDateSegmentsIncomplete([seg("year", "2026"), seg("month", "mm")])).toBe(true);
    expect(isDateSegmentsIncomplete([seg("year", "2026"), seg("month", "05")])).toBe(false);

    const lateNight = parseLocalDateTimeString("2026-12-31T23:59");
    expect(lateNight).toBeInstanceOf(internationalizedDate.CalendarDateTime);
    expect(formatLocalDateTimeString(lateNight)).toBe("2026-12-31T23:59");
    expect(parseLocalDateTimeString("2026-05-15T24:00")).toBeUndefined();

    const dpValue = ref("2026-05-15");
    const dtpValue = ref("2026-05-15T18:30");
    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(DatePicker, {
            modelValue: dpValue.value,
            "onUpdate:modelValue": (v: string) => {
              dpValue.value = v;
            },
          }),
          h(DateTimePicker, {
            modelValue: dtpValue.value,
            min: "2026-05-15T01:15",
            max: "2026-05-15T23:45",
            locale: "en-US",
            "onUpdate:modelValue": (v: string) => {
              dtpValue.value = v;
            },
          }),
        ]),
    });
    await nextTick();

    const siteStore = useSiteStore();
    siteStore.setLocale("zh-CN");
    await nextTick();
    expect(mounted.container.querySelectorAll('[aria-label="打开日历"]')).toHaveLength(2);

    siteStore.setLocale("en");
    await nextTick();
    const shells = [...mounted.container.querySelectorAll<HTMLElement>("[data-date-shell]")];
    shells[0]!.querySelector<HTMLButtonElement>('[aria-label="Clear"]')!.click();
    await nextTick();
    await nextTick();
    expect(dpValue.value).toBe("");
    expect(document.activeElement).toBe(shells[0]!.querySelector("[data-date-segment]"));

    shells[1]!.querySelector<HTMLButtonElement>('[aria-label="Open calendar"]')!.click();
    await vi.waitFor(() =>
      expect(document.body.querySelector("[data-popover-content]")).not.toBeNull(),
    );

    const hourInput = document.body.querySelector<HTMLInputElement>('[aria-label="Hour"]')!;
    const minuteInput = document.body.querySelector<HTMLInputElement>('[aria-label="Minute"]')!;
    hourInput.value = "7";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    hourInput.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(dtpValue.value).toBe("2026-05-15T07:30");
    expect(hourInput.value).toBe("07");

    minuteInput.value = "59";
    minuteInput.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
    hourInput.value = "25";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    hourInput.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(dtpValue.value).toBe("2026-05-15T23:45");
    expect(hourInput.value).toBe("23");

    mounted.unmount();
    await nextTick();
  });
});

describe("Tooltips, ControlHandle, and ToastViewport", () => {
  it("renders Reka Tooltip on icon/editor buttons and standalone Tooltip with deduplicated aria-describedby", async () => {
    const mounted = mountComponent({
      render: () =>
        h(TooltipProvider, { delayDuration: 0 }, () =>
          h("div", [
            h(IconButton, { id: "ib-1", label: "Search", shortcut: "⌘K" }, () => "S"),
            h(ThemeToggle),
            h(LocaleToggle),
            h(EditorToolButton, { id: "etb-plain", label: "Undo" }, () => "U"),
            h(
              EditorToolButton,
              { id: "etb-key", label: "Bold", shortcut: "⌘B", pressed: true },
              () => "B",
            ),
          ]),
        ),
    });
    await nextTick();

    const iconBtn = mounted.container.querySelector<HTMLButtonElement>("#ib-1")!;
    const undoBtn = mounted.container.querySelector<HTMLButtonElement>("#etb-plain")!;
    const boldBtn = mounted.container.querySelector<HTMLButtonElement>("#etb-key")!;

    iconBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => {
      const tip = document.body.querySelector<HTMLElement>('[data-slot="tooltip-content"]');
      expect(tip?.className).toContain("z-(--z-popover)");
      expect(tip?.textContent).toContain("Search");
      expect(tip?.textContent).toContain("⌘K");
    });
    iconBtn.dispatchEvent(new FocusEvent("blur"));

    undoBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-slot="tooltip-content"]')).not.toBeNull(),
    );
    expect(undoBtn.getAttribute("aria-describedby")).toBeNull();
    undoBtn.dispatchEvent(new FocusEvent("blur"));

    boldBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() => expect(boldBtn.getAttribute("aria-describedby")).toBeTruthy());
    expect(document.getElementById(boldBtn.getAttribute("aria-describedby")!)?.textContent).toBe(
      "⌘B",
    );
    const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    boldBtn.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);
    mounted.unmount();

    const standalone = mountComponent({
      render: () =>
        h(Tooltip, { content: "Standalone tip", delay: 0 }, () =>
          h("button", { id: "tip-btn", type: "button" }, "Hover"),
        ),
    });
    await nextTick();
    standalone.container
      .querySelector<HTMLButtonElement>("#tip-btn")!
      .dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
        "Standalone tip",
      ),
    );
    standalone.unmount();
  });

  it("exposes ControlHandle across controls and renders ToastViewport polite/assertive live regions", async () => {
    const input = ref<ControlHandle<HTMLInputElement> | null>(null);
    const textarea = ref<ControlHandle<HTMLTextAreaElement> | null>(null);
    const password = ref<ControlHandle<HTMLInputElement> | null>(null);
    const search = ref<ControlHandle<HTMLInputElement> | null>(null);
    const file = ref<(ControlHandle<HTMLInputElement> & { open(): void }) | null>(null);
    const iconBtn = ref<ControlHandle<HTMLButtonElement> | null>(null);
    const editorBtn = ref<ControlHandle<HTMLButtonElement> | null>(null);
    const searchValue = ref("penria");
    const cleared = vi.fn();

    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(Input, { ref: input, id: "in-1", modelValue: "hello" }),
          h(Textarea, { ref: textarea, id: "ta-1", modelValue: "body", autosize: true }),
          h(PasswordInput, { ref: password, modelValue: "secret" }),
          h(SearchInput, {
            ref: search,
            modelValue: searchValue.value,
            "onUpdate:modelValue": (v: string) => (searchValue.value = v),
            onClear: cleared,
          }),
          h(FilePicker, { ref: file, label: "Upload" }),
          h(IconButton, { ref: iconBtn, label: "Close panel" }, () => "x"),
          h(EditorToolButton, { ref: editorBtn, label: "Bold", pressed: true }, () => "B"),
        ]),
    });
    await nextTick();

    expect(input.value?.element).toBe(mounted.container.querySelector("#in-1"));
    expect(textarea.value?.element).toBe(mounted.container.querySelector("#ta-1"));
    expect(iconBtn.value?.element?.getAttribute("aria-label")).toBe("Close panel");
    expect(editorBtn.value?.element?.getAttribute("aria-pressed")).toBe("true");

    const pwEl = password.value!.element!;
    pwEl.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(password.value!.element).toBe(pwEl);
    expect(pwEl.type).toBe("text");

    const srEl = search.value!.element!;
    srEl.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(searchValue.value).toBe("");
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(srEl);

    const fileClickSpy = vi.spyOn(file.value!.element!, "click");
    file.value!.open();
    expect(fileClickSpy).toHaveBeenCalledTimes(1);
    file.value!.focus();
    expect(document.activeElement?.tagName).toBe("BUTTON");
    mounted.unmount();

    vi.useFakeTimers();
    const toastMount = mountComponent({ render: () => h(ToastViewport) });
    const store = useToastStore();
    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    expect(viewport.className).toContain("z-(--z-toast)");

    store.toast("Saved", "success");
    await nextTick();
    await nextTick();
    expect(viewport.querySelector("[data-toast-item]")?.getAttribute("role")).toBe("status");

    store.toast("Failed", "error");
    await nextTick();
    await nextTick();
    const errorItem = viewport.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(errorItem.getAttribute("role")).toBe("alert");
    expect(errorItem.getAttribute("aria-live")).toBe("assertive");
    errorItem.querySelector("button")!.click();
    await nextTick();
    vi.advanceTimersByTime(160);
    await nextTick();
    expect(store.toastItem).toBeNull();
    toastMount.unmount();
  });
});
