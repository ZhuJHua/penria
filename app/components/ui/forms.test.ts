// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h, nextTick, type VNode } from "vue";
import Checkbox from "./Checkbox.vue";
import DatePicker from "./DatePicker.vue";
import Field from "./Field.vue";
import Input from "./Input.vue";
import NumberInput from "./NumberInput.vue";
import RadioGroup from "./RadioGroup.vue";
import SegmentedControl from "./SegmentedControl.vue";
import Select from "./Select.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";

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
    render: () => h(DatePicker, { modelValue: "2026-05-15", locale: "en-US" }),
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
    render: () =>
      h(SegmentedControl, { groupId: "field-seg", modelValue: "public", options: CHOICE_OPTIONS }),
  },
];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Field.vue & Form Controls", () => {
  it("preserves matching Field label and control IDs in SSR output", async () => {
    const html = await renderSsr(
      defineComponent({
        render: () =>
          h(Field, { label: "Title", hint: "Slug hint", error: "Required" }, () =>
            h(Input, { modelValue: "" }),
          ),
      }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const id = doc.querySelector("label[for]")?.getAttribute("for") ?? "";
    expect(id).toBeTruthy();
    expect(doc.querySelector(`[id="${id}"][aria-invalid="true"]`)).not.toBeNull();
  });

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
        const describedBy = target?.getAttribute("aria-describedby") ?? "";
        expect(describedBy).toContain(`${domId}-hint`);
        expect(describedBy).toContain(`${domId}-error`);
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
              { label: "Group", htmlFor, hint: "Hint", error: "Error", disabled: true },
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
