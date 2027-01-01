// @vitest-environment happy-dom
import * as internationalizedDate from "@internationalized/date";
import { ConfigProvider, TooltipProvider } from "reka-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { DEFAULT_UI_LABELS, provideUiConfig, type ToastItem } from "../config";
import {
  formatLocalDateString,
  formatLocalDateTimeString,
  parseLocalDateString,
  parseLocalDateTimeString,
} from "../date-field";
import type { ControlHandle } from "../field";
import { mountComponent, renderSsr } from "../test-utils";
import { cn, tv } from "../tv";
import Button from "./Button.vue";
import DatePicker from "./DatePicker.vue";
import DateTimePicker from "./DateTimePicker.vue";
import FilePicker from "./FilePicker.vue";
import IconButton from "./IconButton.vue";
import Input from "./Input.vue";
import NumberInput from "./NumberInput.vue";
import PasswordInput from "./PasswordInput.vue";
import SearchInput from "./SearchInput.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select from "./Select.vue";
import ToastViewport from "./ToastViewport.vue";
import Tooltip from "./Tooltip.vue";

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
  it("merges Penria custom theme tokens and renders Button variants (busy, custom tag)", async () => {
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
    expect(cn("text-heading-sm text-ink", "text-heading-md")).toBe("text-ink text-heading-md");
    expect(cn("min-h-button duration-fast", "min-h-control duration-theme")).toBe(
      "min-h-control duration-theme",
    );

    const onClick = vi.fn();
    const mounted = mountComponent({
      render: () =>
        h("div", [
          h(Button, { id: "btn-primary", variant: "primary", busy: true }, () => "Saving"),
          h(Button, { id: "btn-link", as: "a", href: "/about", variant: "quiet" }, () => "About"),
          h(Button, { id: "btn-off", as: "a", href: "/x", disabled: true, onClick }, () => "Off"),
        ]),
    });
    await nextTick();

    const primary = mounted.container.querySelector<HTMLButtonElement>("#btn-primary")!;
    expect(primary.disabled).toBe(true);
    expect(primary.getAttribute("aria-busy")).toBe("true");
    expect(mounted.container.querySelector("#btn-link")?.getAttribute("type")).toBeNull();
    mounted.container.querySelector<HTMLElement>("#btn-off")!.click();
    expect(onClick).not.toHaveBeenCalled();
    mounted.unmount();
  });

  it("keeps one SegmentedControl option on and supports roving keys", async () => {
    const model = ref("a");
    const updates: string[] = [];
    const mounted = mountComponent({
      render: () =>
        h(SegmentedControl, {
          label: "Mode",
          modelValue: model.value,
          options: SEGMENT_OPTIONS,
          "onUpdate:modelValue": (v: string) => {
            updates.push(v);
            model.value = v;
          },
        }),
    });
    await nextTick();

    const buttons = [...mounted.container.querySelectorAll<HTMLButtonElement>("button")];
    buttons[0]!.click();
    buttons[1]!.click();
    await nextTick();
    expect(updates).toEqual(["b"]);
    buttons[1]!.focus();
    buttons[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await nextTick();
    expect(document.activeElement).toBe(buttons[2]);
    mounted.unmount();
  });

  it("renders the empty Select label in SSR and emits null for it", async () => {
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
        h(ConfigProvider, { locale: "en" }, () =>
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
        ),
    });
    await nextTick();

    const shells = [...mounted.container.querySelectorAll<HTMLElement>("[data-date-shell]")];
    shells[0]!.querySelector<HTMLButtonElement>('[aria-label="Clear"]')!.click();
    await nextTick();
    expect(dp.value).toBe("");

    shells[1]!.querySelector<HTMLButtonElement>('[aria-label="Open calendar"]')!.click();
    await vi.waitFor(() =>
      expect(document.body.querySelector("[data-popover-content]")).not.toBeNull(),
    );
    const hour = document.body.querySelector<HTMLElement>('[data-time-segment="hour"]')!;
    hour.focus();
    for (const key of ["0", "7"]) {
      hour.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await nextTick();
    }
    expect(dtp.value).toBe("2026-05-15T07:30");
    mounted.unmount();
  });

  it("renders Tooltip on IconButton, exposes ControlHandle, and announces Toasts", async () => {
    const input = ref<ControlHandle<HTMLInputElement> | null>(null);
    const password = ref<ControlHandle<HTMLInputElement> | null>(null);
    const search = ref<ControlHandle<HTMLInputElement> | null>(null);
    const searchVal = ref("penria");

    const mounted = mountComponent({
      setup: () => () =>
        h(TooltipProvider, { delayDuration: 0 }, () =>
          h("div", [
            h(IconButton, { id: "ib-1", label: "Search", shortcut: "⌘K" }, () => "S"),
            h(
              IconButton,
              { id: "etb-1", variant: "toolbar", label: "Bold", pressed: true },
              () => "B",
            ),
            h(Tooltip, { content: "Home", decorative: true }, () =>
              h("a", { id: "tip-link", href: "/", "aria-label": "Home" }),
            ),
            h(Input, { ref: input, id: "in-1", modelValue: "hello" }),
            h(PasswordInput, { ref: password, modelValue: "secret" }),
            h(SearchInput, {
              ref: search,
              modelValue: searchVal.value,
              "onUpdate:modelValue": (v: string) => (searchVal.value = v),
            }),
            h(FilePicker, { label: "Upload" }),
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
    expect(iconBtn.hasAttribute("aria-pressed")).toBe(false);
    const link = mounted.container.querySelector<HTMLElement>("#tip-link")!;
    link.dispatchEvent(new FocusEvent("focus"));
    await vi.waitFor(() =>
      expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain(
        "Home",
      ),
    );
    expect(link.hasAttribute("aria-describedby")).toBe(false);
    const md = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    mounted.container.querySelector("#etb-1")!.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);

    expect(input.value?.element).toBe(mounted.container.querySelector("#in-1"));
    password.value!.element!.parentElement!.querySelector("button")!.click();
    search.value!.element!.parentElement!.querySelector("button")!.click();
    await nextTick();
    expect(password.value!.element!.type).toBe("text");
    expect(searchVal.value).toBe("");
    const fileInput = mounted.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const clickSpy = vi.spyOn(fileInput, "click");
    (fileInput.nextElementSibling as HTMLButtonElement).click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    mounted.unmount();

    const item = ref<ToastItem | null>(null);
    const open = ref(false);
    const toastMount = mountComponent({
      setup() {
        provideUiConfig({
          labels: ref({ ...DEFAULT_UI_LABELS, dismiss: "Dismiss notice" }),
          scheduleMeasure: (task) => task(),
        });
        return () =>
          h(ToastViewport, {
            item: item.value,
            open: open.value,
            "onUpdate:open": (v: boolean) => (open.value = v),
          });
      },
    });
    const viewport = document.body.querySelector<HTMLElement>("[data-toast-viewport]")!;
    item.value = { id: 1, message: "Saved", tone: "success" };
    open.value = true;
    await nextTick();
    await nextTick();
    const announced = () =>
      [...document.querySelectorAll('[aria-live]:not([aria-live="off"])')].map((el) =>
        [el.getAttribute("aria-live"), el.textContent?.trim()].join(" "),
      );
    await vi.waitFor(() => expect(announced()).toEqual(["polite Notification Saved"]));
    item.value = { id: 2, message: "Failed", tone: "error" };
    await nextTick();
    await nextTick();
    const err = viewport.querySelector<HTMLElement>("[data-toast-item]")!;
    await vi.waitFor(() => expect(announced()).toEqual(["assertive Notification Failed"]));
    const closeBtn = err.querySelector<HTMLButtonElement>("button")!;
    expect(closeBtn.getAttribute("aria-label")).toBe("Dismiss notice");
    closeBtn.click();
    await nextTick();
    expect(open.value).toBe(false);
    toastMount.unmount();
  });
});
