// @vitest-environment happy-dom
import * as internationalizedDate from "@internationalized/date";
import { TooltipProvider } from "reka-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import Button from "./Button.vue";
import DatePicker, { formatLocalDateString, parseLocalDateString } from "./DatePicker.vue";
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
import NumberInput from "./NumberInput.vue";
import PasswordInput from "./PasswordInput.vue";
import SearchInput from "./SearchInput.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select, { SELECT_EMPTY_SENTINEL } from "./Select.vue";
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("UI Primitives", () => {
  it("merges Penria custom theme tokens and renders Button variants (busy, custom tag, asChild)", async () => {
    const sample = tv({
      base: "text-control text-ink rounded-control border border-control-edge",
      variants: { tone: { default: "", error: "text-danger border-danger-accent" } },
    });
    const out = sample({ tone: "error", class: "rounded-none" });
    expect(out).toContain("text-control");
    expect(out).toContain("text-danger");
    expect(out).toContain("rounded-none");
    expect(out).not.toContain("text-ink");
    expect(out).not.toContain("rounded-control");
    expect(cn("text-meta text-ink", "text-control")).toBe("text-ink text-control");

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
    expect(mounted.container.querySelector("#btn-link")?.getAttribute("type")).toBeNull();
    expect(mounted.container.querySelector("#btn-slot")?.className).toContain("rounded-control");
    mounted.unmount();
  });

  it("prevents deselecting active FilterTabs/SegmentedControl items and supports roving keys", async () => {
    const tab = ref("a");
    const seg = ref("a");
    const tabUpdates: string[] = [];
    const segUpdates: string[] = [];

    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(FilterTabs, {
            groupId: "tabs",
            label: "Filter",
            modelValue: tab.value,
            options: SEGMENT_OPTIONS,
            "onUpdate:modelValue": (v: string) => {
              tabUpdates.push(v);
              tab.value = v;
            },
          }),
          h(SegmentedControl, {
            groupId: "seg",
            label: "Mode",
            modelValue: seg.value,
            options: SEGMENT_OPTIONS,
            "onUpdate:modelValue": (v: string) => {
              segUpdates.push(v);
              seg.value = v;
            },
          }),
        ]),
    });
    await nextTick();

    const tabBtns = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>('[data-ink-group="tabs"] button'),
    ];
    tabBtns[0]!.click();
    tabBtns[1]!.click();
    await nextTick();
    expect(tabUpdates).toEqual(["b"]);
    tabBtns[1]!.focus();
    tabBtns[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await nextTick();
    expect(document.activeElement).toBe(tabBtns[2]);

    const segBtns = [
      ...mounted.container.querySelectorAll<HTMLButtonElement>('[data-ink-group="seg"] button'),
    ];
    segBtns[0]!.click();
    segBtns[1]!.click();
    await nextTick();
    expect(segUpdates).toEqual(["b"]);
    mounted.unmount();
  });

  it("renders Select in SSR without leaking sentinel and maps empty option to null", async () => {
    const html = await renderSsr(
      defineComponent({
        render: () =>
          h(Select, {
            id: "cat",
            modelValue: null,
            emptyLabel: "Uncategorized",
            options: VISIBILITY_OPTIONS,
          }),
      }),
    );
    expect(html).toContain("Uncategorized");
    expect(html).not.toContain(SELECT_EMPTY_SENTINEL);

    const emitted: unknown[] = [];
    const mounted = mountComponent({
      render: () =>
        h(Select, {
          id: "sel-1",
          modelValue: "public",
          emptyLabel: "All",
          options: VISIBILITY_OPTIONS,
          "onUpdate:modelValue": (v: unknown) => emitted.push(v),
        }),
    });
    await nextTick();
    mounted.container
      .querySelector<HTMLButtonElement>("#sel-1")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() => expect(document.body.querySelector('[role="option"]')).not.toBeNull());
    document.body
      .querySelector<HTMLElement>('[role="option"]')!
      .dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    await nextTick();
    expect(emitted).toEqual([null]);
    mounted.unmount();
  });

  it("clamps NumberInput bounds and maps blank input to null", async () => {
    const model = ref<number | null>(-5);
    const emitted: Array<number | null> = [];
    const mounted = mountComponent({
      setup: () => () =>
        h(NumberInput, {
          id: "num",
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

    const input = mounted.container.querySelector<HTMLInputElement>("#num")!;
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

  it("parses/formats local dates without UTC shift and updates DatePicker / DateTimePicker", async () => {
    expect(formatLocalDateString(parseLocalDateString("2024-02-29"))).toBe("2024-02-29");
    expect(parseLocalDateString("2026-02-29")).toBeUndefined();
    const lateNight = parseLocalDateTimeString("2026-12-31T23:59");
    expect(lateNight).toBeInstanceOf(internationalizedDate.CalendarDateTime);
    expect(formatLocalDateTimeString(lateNight)).toBe("2026-12-31T23:59");

    const dp = ref("2026-05-15");
    const dtp = ref("2026-05-15T18:30");
    const mounted = mountComponent({
      setup: () => () =>
        h("div", [
          h(DatePicker, {
            modelValue: dp.value,
            "onUpdate:modelValue": (v: string) => (dp.value = v),
          }),
          h(DateTimePicker, {
            modelValue: dtp.value,
            "onUpdate:modelValue": (v: string) => (dtp.value = v),
          }),
        ]),
    });
    useSiteStore().setLocale("en");
    await nextTick();

    const shells = [...mounted.container.querySelectorAll<HTMLElement>("[data-date-shell]")];
    shells[0]!.querySelector<HTMLButtonElement>('[aria-label="Clear"]')!.click();
    await nextTick();
    expect(dp.value).toBe("");

    shells[1]!.querySelector<HTMLButtonElement>('[aria-label="Open calendar"]')!.click();
    await vi.waitFor(() =>
      expect(document.body.querySelector("[data-popover-content]")).not.toBeNull(),
    );
    const hourInput = document.body.querySelector<HTMLInputElement>('[aria-label="Hour"]')!;
    hourInput.value = "7";
    hourInput.dispatchEvent(new Event("input", { bubbles: true }));
    hourInput.dispatchEvent(new Event("blur"));
    await nextTick();
    expect(dtp.value).toBe("2026-05-15T07:30");
    mounted.unmount();
  });

  it("renders Tooltip on IconButton/EditorToolButton, exposes ControlHandle, and announces Toasts", async () => {
    const input = ref<ControlHandle<HTMLInputElement> | null>(null);
    const password = ref<ControlHandle<HTMLInputElement> | null>(null);
    const search = ref<ControlHandle<HTMLInputElement> | null>(null);
    const file = ref<(ControlHandle<HTMLInputElement> & { open(): void }) | null>(null);
    const searchVal = ref("penria");

    const mounted = mountComponent({
      setup: () => () =>
        h(TooltipProvider, { delayDuration: 0 }, () =>
          h("div", [
            h(IconButton, { id: "ib-1", label: "Search", shortcut: "⌘K" }, () => "S"),
            h(EditorToolButton, { id: "etb-1", label: "Bold", pressed: true }, () => "B"),
            h(Tooltip, { content: "Tip", delay: 0 }, () =>
              h("button", { id: "tip-btn", type: "button" }, "Hover"),
            ),
            h(Input, { ref: input, id: "in-1", modelValue: "hello" }),
            h(PasswordInput, { ref: password, modelValue: "secret" }),
            h(SearchInput, {
              ref: search,
              modelValue: searchVal.value,
              "onUpdate:modelValue": (v: string) => (searchVal.value = v),
            }),
            h(FilePicker, { ref: file, label: "Upload" }),
          ]),
        ),
    });
    await nextTick();

    const iconBtn = mounted.container.querySelector<HTMLButtonElement>("#ib-1")!;
    iconBtn.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
        "Search",
      ),
    );
    const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    mounted.container.querySelector("#etb-1")!.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);

    expect(input.value?.element).toBe(mounted.container.querySelector("#in-1"));
    password.value!.element!.parentElement!.querySelector("button")!.click();
    search.value!.element!.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(password.value!.element!.type).toBe("text");
    expect(searchVal.value).toBe("");
    const clickSpy = vi.spyOn(file.value!.element!, "click");
    file.value!.open();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    mounted.unmount();

    vi.useFakeTimers();
    const toastMount = mountComponent({ render: () => h(ToastViewport) });
    const store = useToastStore();
    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    store.toast("Saved", "success");
    await nextTick();
    await nextTick();
    expect(viewport.querySelector("[data-toast-item]")?.getAttribute("role")).toBe("status");
    store.toast("Failed", "error");
    await nextTick();
    await nextTick();
    const err = viewport.querySelector<HTMLElement>("[data-toast-item]")!;
    expect(err.getAttribute("role")).toBe("alert");
    err.querySelector("button")!.click();
    vi.advanceTimersByTime(160);
    await nextTick();
    expect(store.toastItem).toBeNull();
    toastMount.unmount();
  });
});
