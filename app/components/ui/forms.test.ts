// @vitest-environment happy-dom
import { injectFieldRootContext } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h, nextTick, ref, type VNode } from "vue";
import Checkbox from "./Checkbox.vue";
import Checkline from "./Checkline.vue";
import DatePicker from "./DatePicker.vue";
import DateTimePicker from "./DateTimePicker.vue";
import Field from "./Field.vue";
import FilePicker from "./FilePicker.vue";
import Input from "./Input.vue";
import NumberInput from "./NumberInput.vue";
import PasswordInput from "./PasswordInput.vue";
import SearchInput from "./SearchInput.vue";
import Select from "./Select.vue";
import Switch from "./Switch.vue";
import Textarea from "./Textarea.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";

const SELECT_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
] as const;

interface ControlCase {
  name: string;
  render: (id?: string) => VNode;
}

const CONTROL_CASES: readonly ControlCase[] = [
  {
    name: "Input",
    render: (id) => h(Input, { ...(id ? { id } : {}), modelValue: "hello" }),
  },
  {
    name: "Input (with affix)",
    render: (id) =>
      h(Input, { ...(id ? { id } : {}), modelValue: "slug" }, { prefix: () => "/posts/" }),
  },
  {
    name: "Textarea",
    render: (id) => h(Textarea, { ...(id ? { id } : {}), modelValue: "notes" }),
  },
  {
    name: "PasswordInput",
    render: (id) => h(PasswordInput, { ...(id ? { id } : {}), modelValue: "secret" }),
  },
  {
    name: "SearchInput",
    render: (id) => h(SearchInput, { ...(id ? { id } : {}), modelValue: "query" }),
  },
  {
    name: "FilePicker",
    render: (id) => h(FilePicker, { ...(id ? { id } : {}), label: "Choose" }),
  },
  {
    name: "Select",
    render: (id) =>
      h(Select, { ...(id ? { id } : {}), modelValue: "public", options: SELECT_OPTIONS }),
  },
  {
    name: "NumberInput",
    render: (id) => h(NumberInput, { ...(id ? { id } : {}), modelValue: 5 }),
  },
  {
    name: "Checkbox",
    render: (id) => h(Checkbox, { ...(id ? { id } : {}), modelValue: false }),
  },
  {
    name: "Checkline",
    render: (id) => h(Checkline, { ...(id ? { id } : {}), modelValue: true, label: "Agree" }),
  },
  {
    name: "Switch (standalone)",
    render: (id) => h(Switch, { ...(id ? { id } : {}), modelValue: false }),
  },
  {
    name: "Switch (with label)",
    render: (id) =>
      h(Switch, { ...(id ? { id } : {}), modelValue: true, label: "Enable notifications" }),
  },
  {
    name: "DatePicker",
    render: (id) =>
      h(DatePicker, { ...(id ? { id } : {}), modelValue: "2026-05-15", locale: "en-US" }),
  },
  {
    name: "DateTimePicker",
    render: (id) =>
      h(DateTimePicker, {
        ...(id ? { id } : {}),
        modelValue: "2026-05-15T18:30",
        locale: "en-US",
      }),
  },
];

function extractFirstLabelFor(html: string): string | null {
  return html.match(/<label[^>]*\bfor="([^"]+)"/)?.[1] ?? null;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Field.vue & Form Controls SSR + DOM control ID wiring", () => {
  it.each(CONTROL_CASES)(
    "(a) matches auto-generated Reka field ID across SSR and DOM for $name",
    async ({ render }) => {
      const Spec = defineComponent({
        render: () =>
          h(Field, { label: "Field Label", hint: "Helpful hint", error: "Validation error" }, () =>
            render(),
          ),
      });

      const ssrHtml = await renderSsr(Spec);
      const ssrFor = extractFirstLabelFor(ssrHtml);
      expect(ssrFor).toBeTruthy();
      expect(ssrHtml).toContain(`id="${ssrFor}"`);
      expect(ssrHtml).toContain(`id="${ssrFor}-hint"`);
      expect(ssrHtml).toContain(`id="${ssrFor}-error"`);

      const mounted = mountComponent(Spec);
      await nextTick();
      const label = mounted.container.querySelector("label")!;
      const domFor = label.getAttribute("for")!;
      expect(domFor).toBeTruthy();
      expect(mounted.container.querySelector(`[id="${domFor}"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${domFor}-hint"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${domFor}-error"]`)).not.toBeNull();
      mounted.unmount();
    },
  );

  it.each(CONTROL_CASES)(
    "(b) matches <Field html-for='custom'> across SSR and DOM for $name without mutating Reka fieldContext.fieldId",
    async ({ name, render }) => {
      const customId = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const observedRekaFieldIds: string[] = [];

      const RekaFieldIdProbe = defineComponent({
        setup() {
          const ctx = injectFieldRootContext();
          observedRekaFieldIds.push(ctx.fieldId.value);
          return () => null;
        },
      });

      const Spec = defineComponent({
        render: () =>
          h(
            Field,
            {
              label: "Field Label",
              htmlFor: customId,
              hint: "Helpful hint",
              error: "Validation error",
            },
            () => [render(), h(RekaFieldIdProbe)],
          ),
      });

      const ssrHtml = await renderSsr(Spec);
      expect(extractFirstLabelFor(ssrHtml)).toBe(customId);
      expect(ssrHtml).toContain(`id="${customId}"`);
      expect(ssrHtml).toContain(`id="${customId}-hint"`);
      expect(ssrHtml).toContain(`id="${customId}-error"`);

      const mounted = mountComponent(Spec);
      await nextTick();
      const label = mounted.container.querySelector("label")!;
      expect(label.getAttribute("for")).toBe(customId);
      expect(mounted.container.querySelector(`[id="${customId}"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${customId}-hint"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${customId}-error"]`)).not.toBeNull();

      // Reka's internal fieldContext.fieldId must NEVER be overwritten with htmlFor.
      expect(observedRekaFieldIds.length).toBeGreaterThanOrEqual(2);
      for (const rekaId of observedRekaFieldIds) {
        expect(rekaId).not.toBe(customId);
        expect(rekaId).toContain("reka-field");
      }

      mounted.unmount();
    },
  );

  it.each(CONTROL_CASES)(
    "(c) matches <Control id='direct'> across SSR and DOM for $name when <Field> omits htmlFor",
    async ({ name, render }) => {
      const directId = `direct-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const Spec = defineComponent({
        render: () =>
          h(Field, { label: "Field Label", hint: "Helpful hint", error: "Validation error" }, () =>
            render(directId),
          ),
      });

      const ssrHtml = await renderSsr(Spec);
      expect(extractFirstLabelFor(ssrHtml)).toBe(directId);
      expect(ssrHtml).toContain(`id="${directId}"`);
      expect(ssrHtml).toContain(`id="${directId}-hint"`);
      expect(ssrHtml).toContain(`id="${directId}-error"`);

      const mounted = mountComponent(Spec);
      await nextTick();
      const label = mounted.container.querySelector("label")!;
      expect(label.getAttribute("for")).toBe(directId);
      expect(mounted.container.querySelector(`[id="${directId}"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${directId}-hint"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${directId}-error"]`)).not.toBeNull();
      mounted.unmount();
    },
  );

  it("matches <Control id='nested'> inside a wrapper element in both SSR and DOM and reacts to dynamic id updates", async () => {
    const dynamicId = ref("nested-initial");
    const Spec = defineComponent({
      setup() {
        return () =>
          h(Field, { label: "Wrapped Input", hint: "Nested control" }, () =>
            h("div", { id: "layout-row", class: "flex gap-2" }, [
              h(Input, { id: dynamicId.value, modelValue: "val" }),
            ]),
          );
      },
    });

    const ssrHtml = await renderSsr(Spec);
    expect(extractFirstLabelFor(ssrHtml)).toBe("nested-initial");
    expect(ssrHtml).toContain('id="nested-initial"');
    expect(ssrHtml).toContain('id="nested-initial-hint"');

    const mounted = mountComponent(Spec);
    await nextTick();
    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("nested-initial");
    expect(mounted.container.querySelector("#nested-initial")).not.toBeNull();

    dynamicId.value = "nested-updated";
    await nextTick();
    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("nested-updated");
    expect(mounted.container.querySelector("#nested-updated")).not.toBeNull();
    expect(mounted.container.querySelector("#nested-updated-hint")).not.toBeNull();

    mounted.unmount();
  });
});
