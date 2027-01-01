// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { h, nextTick, ref, type VNode } from "vue";
import { mountComponent, renderSsr } from "../test-utils";
import Checkbox from "./Checkbox.vue";
import DatePicker from "./DatePicker.vue";
import DateTimePicker from "./DateTimePicker.vue";
import Field from "./Field.vue";
import Input from "./Input.vue";
import NumberInput from "./NumberInput.vue";
import RadioGroup from "./RadioGroup.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select from "./Select.vue";

const CHOICE_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
] as const;

const LABELABLE_CASES: ReadonlyArray<{
  name: string;
  render: () => VNode;
  getAriaTarget?: (container: HTMLElement) => HTMLElement | null;
}> = [
  { name: "Input", render: () => h(Input, { modelValue: "hello" }) },
  { name: "Select", render: () => h(Select, { modelValue: "public", options: CHOICE_OPTIONS }) },
  { name: "NumberInput", render: () => h(NumberInput, { modelValue: 5 }) },
  {
    name: "DatePicker",
    render: () => h(DatePicker, { modelValue: "2026-05-15" }),
    getAriaTarget: (c) => c.querySelector<HTMLElement>('[role="group"]'),
  },
  { name: "Checkbox", render: () => h(Checkbox, { modelValue: false }) },
];

const GROUP_CASES: ReadonlyArray<{
  name: string;
  role: "radiogroup" | "group";
  render: () => VNode;
}> = [
  {
    name: "RadioGroup",
    role: "radiogroup",
    render: () => h(RadioGroup, { modelValue: "public", options: CHOICE_OPTIONS }),
  },
  {
    name: "SegmentedControl",
    role: "group",
    render: () => h(SegmentedControl, { modelValue: "public", options: CHOICE_OPTIONS }),
  },
];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Field.vue & Form Controls", () => {
  it.each(LABELABLE_CASES)(
    "links the label, hint and error to $name during SSR",
    async ({ render, getAriaTarget }) => {
      const html = await renderSsr({
        render: () => h(Field, { label: "Title", hint: "Slug hint", error: "Required" }, render),
      });
      const doc = new DOMParser().parseFromString(html, "text/html");
      const id = doc.querySelector("label[for]")?.getAttribute("for") ?? "";
      expect(id).toBeTruthy();
      expect(doc.getElementById(id)).not.toBeNull();
      const target = getAriaTarget?.(doc.body) ?? doc.getElementById(id);
      expect(target?.getAttribute("aria-invalid")).toBe("true");
      expect(target?.getAttribute("aria-describedby")).toBe(`${id}-hint ${id}-error`);
      expect(doc.getElementById(`${id}-hint`)?.textContent).toContain("Slug hint");
      expect(doc.getElementById(`${id}-error`)?.textContent).toContain("Required");
    },
  );

  it.each(LABELABLE_CASES)(
    "wires auto-generated and explicit htmlFor IDs + ARIA state for $name",
    async ({ name, render, getAriaTarget }) => {
      for (const htmlFor of [undefined, `custom-${name.toLowerCase()}`]) {
        const mounted = mountComponent({
          render: () => h(Field, { label: "Label", htmlFor, hint: "Hint", error: "Error" }, render),
        });
        await nextTick();
        await nextTick();

        const domId = mounted.container.querySelector("label")?.getAttribute("for") ?? "";
        expect(domId).toBeTruthy();
        if (htmlFor) expect(domId).toBe(htmlFor);
        expect(mounted.container.querySelector(`[id="${domId}"]`)).not.toBeNull();

        const target =
          getAriaTarget?.(mounted.container) ??
          mounted.container.querySelector<HTMLElement>(`[id="${domId}"]`);
        expect(target?.getAttribute("aria-invalid")).toBe("true");
        expect(target?.getAttribute("aria-describedby")).toBe(`${domId}-hint ${domId}-error`);
        mounted.unmount();
      }
    },
  );

  it.each(GROUP_CASES)(
    "renders span label and wires group ARIA + invalid/disabled state for $name",
    async ({ name, role, render }) => {
      for (const htmlFor of [undefined, `group-${name.toLowerCase()}`]) {
        const mounted = mountComponent({
          render: () =>
            h(
              Field,
              {
                group: true,
                label: "Group",
                htmlFor,
                hint: "Hint",
                error: "Error",
                disabled: true,
              },
              render,
            ),
        });
        await nextTick();
        await nextTick();

        const group = mounted.container.querySelector<HTMLElement>(`[role="${role}"]`)!;
        const labelId = group.getAttribute("aria-labelledby")!;
        const baseId = labelId.replace(/-label$/, "");
        if (htmlFor) expect(baseId).toBe(htmlFor);

        expect(mounted.container.querySelector(`[id="${labelId}"]`)?.tagName).toBe("SPAN");
        expect(mounted.container.querySelector(`label[for="${baseId}"]`)).toBeNull();
        expect(group.getAttribute("aria-invalid")).toBe("true");
        expect(group.getAttribute("aria-describedby")).toContain(`${baseId}-hint`);
        expect(group.getAttribute("aria-describedby")).toContain(`${baseId}-error`);
        expect([...group.querySelectorAll("button")].every((btn) => btn.disabled)).toBe(true);
        mounted.unmount();
      }
    },
  );
});

describe("DateTimePicker.vue time row", () => {
  async function openTimeRow(initial: string, min?: string) {
    const model = ref(initial);
    const { unmount } = mountComponent({
      render: () =>
        h(DateTimePicker, {
          modelValue: model.value,
          min,
          "onUpdate:modelValue": (value: string) => {
            model.value = value;
          },
        }),
    });
    document.querySelector<HTMLElement>('button[aria-label="Open calendar"]')?.click();
    await vi.waitFor(() => expect(document.querySelector("[data-time-segment]")).not.toBeNull());
    const segment = (part: string) =>
      document.querySelector<HTMLElement>(`[data-time-segment="${part}"]`) as HTMLElement;
    const press = async (part: string, key: string) => {
      segment(part).focus();
      segment(part).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await nextTick();
    };
    const leave = async () => {
      segment("hour").dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      await nextTick();
    };
    return { model, segment, press, leave, unmount };
  }

  it("starts from midnight when empty and applies a typed hour at once", async () => {
    const { model, press, unmount } = await openTimeRow("");
    await press("hour", "1");
    await press("hour", "7");
    expect(model.value).toMatch(/T17:00$/);
    unmount();
  });

  it("keeps the date when the selected day is pressed again", async () => {
    const { model, unmount } = await openTimeRow("2028-05-15T17:30");
    document.querySelector<HTMLElement>('[data-value="2028-05-15"]')?.click();
    await nextTick();
    expect(model.value).toBe("2028-05-15T17:30");
    unmount();
  });

  it("restores a half-deleted time and applies bounds on leave", async () => {
    const { model, segment, press, leave, unmount } = await openTimeRow(
      "2028-05-15T17:30",
      "2028-05-15T16:00",
    );
    await press("hour", "0");
    await press("hour", "7");
    expect(model.value).toBe("2028-05-15T07:30");
    await leave();
    expect(model.value).toBe("2028-05-15T16:00");

    await press("minute", "Backspace");
    await press("minute", "Backspace");
    expect(segment("minute").textContent?.trim()).toBe("––");
    await leave();
    expect(segment("minute").textContent?.trim()).toBe(model.value.slice(14));
    unmount();
  });
});
