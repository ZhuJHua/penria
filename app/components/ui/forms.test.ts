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
import RadioGroup from "./RadioGroup.vue";
import SearchInput from "./SearchInput.vue";
import Select from "./Select.vue";
import Switch from "./Switch.vue";
import Textarea from "./Textarea.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";

const CHOICE_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
] as const;

interface ControlCase {
  name: string;
  render: () => VNode;
  expectsControlId?: boolean;
  getAriaTarget?: (container: HTMLElement, id: string) => HTMLElement | null;
}

const CONTROL_CASES: readonly ControlCase[] = [
  {
    name: "Input",
    render: () => h(Input, { modelValue: "hello" }),
  },
  {
    name: "Input (with affix)",
    render: () => h(Input, { modelValue: "slug" }, { prefix: () => "/posts/" }),
  },
  {
    name: "Textarea",
    render: () => h(Textarea, { modelValue: "notes" }),
  },
  {
    name: "Select",
    render: () => h(Select, { modelValue: "public", options: CHOICE_OPTIONS }),
  },
  {
    name: "NumberInput",
    render: () => h(NumberInput, { modelValue: 5 }),
  },
  {
    name: "DatePicker",
    render: () => h(DatePicker, { modelValue: "2026-05-15", locale: "en-US" }),
    getAriaTarget: (container) => container.querySelector<HTMLElement>('[role="group"]'),
  },
  {
    name: "DateTimePicker",
    render: () => h(DateTimePicker, { modelValue: "2026-05-15T18:30", locale: "en-US" }),
    getAriaTarget: (container) => container.querySelector<HTMLElement>('[role="group"]'),
  },
  {
    name: "Checkbox",
    render: () => h(Checkbox, { modelValue: false }),
  },
  {
    name: "Checkline",
    render: () => h(Checkline, { modelValue: true, label: "Agree" }),
  },
  {
    name: "Switch (standalone)",
    render: () => h(Switch, { modelValue: false }),
  },
  {
    name: "Switch (with label)",
    render: () => h(Switch, { modelValue: true, label: "Enable notifications" }),
  },
  {
    name: "FilePicker",
    render: () => h(FilePicker, { label: "Choose" }),
    getAriaTarget: (container) => container.querySelector<HTMLElement>("button"),
  },
  {
    name: "PasswordInput",
    render: () => h(PasswordInput, { modelValue: "secret" }),
  },
  {
    name: "SearchInput",
    render: () => h(SearchInput, { modelValue: "query" }),
  },
  {
    name: "RadioGroup",
    render: () => h(RadioGroup, { modelValue: "public", options: CHOICE_OPTIONS }),
    expectsControlId: false,
    getAriaTarget: (container) => container.querySelector<HTMLElement>('[role="radiogroup"]'),
  },
];

function extractFirstLabelFor(html: string): string | null {
  return html.match(/<label[^>]*\bfor="([^"]+)"/)?.[1] ?? null;
}

function splitTokens(raw: string | null): string[] {
  return raw ? raw.trim().split(/\s+/).filter(Boolean) : [];
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Field.vue & Form Controls SSR + DOM control ID and ARIA wiring", () => {
  it.each(CONTROL_CASES)(
    "(a) wires Reka auto-generated fieldId, aria-invalid, and aria-describedby across SSR and DOM for $name",
    async ({ render, expectsControlId = true, getAriaTarget }) => {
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
            { label: "Field Label", hint: "Helpful hint", error: "Validation error" },
            () => [render(), h(RekaFieldIdProbe)],
          ),
      });

      const ssrHtml = await renderSsr(Spec);
      const ssrFor = extractFirstLabelFor(ssrHtml);
      expect(ssrFor).toBeTruthy();
      expect(ssrFor).toBe(observedRekaFieldIds[0]);
      if (expectsControlId) {
        expect(ssrHtml).toContain(`id="${ssrFor}"`);
      }
      expect(ssrHtml).toContain('aria-invalid="true"');
      expect(ssrHtml).toContain(`id="${ssrFor}-hint"`);
      expect(ssrHtml).toContain(`id="${ssrFor}-error"`);

      const mounted = mountComponent(Spec);
      await nextTick();
      await nextTick();
      const label = mounted.container.querySelector("label")!;
      const domFor = label.getAttribute("for")!;
      expect(domFor).toBeTruthy();
      expect(domFor).toBe(observedRekaFieldIds[1]);
      if (expectsControlId) {
        expect(mounted.container.querySelector(`[id="${domFor}"]`)).not.toBeNull();
      }
      expect(mounted.container.querySelector(`[id="${domFor}-hint"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${domFor}-error"]`)).not.toBeNull();

      const ariaTarget = getAriaTarget
        ? getAriaTarget(mounted.container, domFor)
        : mounted.container.querySelector<HTMLElement>(`[id="${domFor}"]`);
      expect(ariaTarget).not.toBeNull();
      expect(ariaTarget!.getAttribute("aria-invalid")).toBe("true");
      const describedByTokens = splitTokens(ariaTarget!.getAttribute("aria-describedby"));
      expect(describedByTokens).toContain(`${domFor}-hint`);
      expect(describedByTokens).toContain(`${domFor}-error`);
      if (!expectsControlId) {
        expect(splitTokens(ariaTarget!.getAttribute("aria-labelledby"))).toContain(label.id);
      }

      mounted.unmount();
    },
  );

  it.each(CONTROL_CASES)(
    "(b) wires <Field html-for='custom'> across SSR and DOM for $name without mutating Reka fieldContext.fieldId",
    async ({ name, render, expectsControlId = true, getAriaTarget }) => {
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
      if (expectsControlId) {
        expect(ssrHtml).toContain(`id="${customId}"`);
      }
      expect(ssrHtml).toContain('aria-invalid="true"');
      expect(ssrHtml).toContain(`id="${customId}-hint"`);
      expect(ssrHtml).toContain(`id="${customId}-error"`);

      const mounted = mountComponent(Spec);
      await nextTick();
      await nextTick();
      const label = mounted.container.querySelector("label")!;
      expect(label.getAttribute("for")).toBe(customId);
      if (expectsControlId) {
        expect(mounted.container.querySelector(`[id="${customId}"]`)).not.toBeNull();
      }
      expect(mounted.container.querySelector(`[id="${customId}-hint"]`)).not.toBeNull();
      expect(mounted.container.querySelector(`[id="${customId}-error"]`)).not.toBeNull();

      const ariaTarget = getAriaTarget
        ? getAriaTarget(mounted.container, customId)
        : mounted.container.querySelector<HTMLElement>(`[id="${customId}"]`);
      expect(ariaTarget).not.toBeNull();
      expect(ariaTarget!.getAttribute("aria-invalid")).toBe("true");
      const describedByTokens = splitTokens(ariaTarget!.getAttribute("aria-describedby"));
      expect(describedByTokens).toContain(`${customId}-hint`);
      expect(describedByTokens).toContain(`${customId}-error`);

      expect(observedRekaFieldIds.length).toBeGreaterThanOrEqual(2);
      for (const rekaId of observedRekaFieldIds) {
        expect(rekaId).not.toBe(customId);
        expect(rekaId).toContain("reka-field");
      }

      mounted.unmount();
    },
  );

  it("reacts cleanly to dynamic htmlFor updates and custom hintId / errorId overrides", async () => {
    const htmlFor = ref<string | undefined>("slug-initial");
    const Spec = defineComponent({
      setup() {
        return () =>
          h(
            Field,
            {
              label: "Post Slug",
              htmlFor: htmlFor.value,
              hint: "Lowercase URL segment",
              error: "Slug is taken",
            },
            () => h(Input, { modelValue: "hello-world" }),
          );
      },
    });

    const mounted = mountComponent(Spec);
    await nextTick();

    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("slug-initial");
    const initialInput = mounted.container.querySelector<HTMLInputElement>("#slug-initial")!;
    expect(initialInput).not.toBeNull();
    expect(splitTokens(initialInput.getAttribute("aria-describedby"))).toEqual([
      "slug-initial-hint",
      "slug-initial-error",
    ]);

    htmlFor.value = "slug-updated";
    await nextTick();
    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("slug-updated");
    const updatedInput = mounted.container.querySelector<HTMLInputElement>("#slug-updated")!;
    expect(updatedInput).not.toBeNull();
    expect(splitTokens(updatedInput.getAttribute("aria-describedby"))).toEqual([
      "slug-updated-hint",
      "slug-updated-error",
    ]);

    htmlFor.value = undefined;
    await nextTick();
    const fallbackFor = mounted.container.querySelector("label")?.getAttribute("for") ?? "";
    expect(fallbackFor).toContain("reka-field");
    expect(mounted.container.querySelector(`[id="${fallbackFor}"]`)).not.toBeNull();

    mounted.unmount();

    const CustomIdsSpec = defineComponent({
      render: () =>
        h(
          Field,
          {
            label: "Token",
            htmlFor: "api-token",
            hint: "Keep secret",
            hintId: "token-help",
            error: "Expired",
            errorId: "token-err",
          },
          () => h(Input, { modelValue: "" }),
        ),
    });
    const customMounted = mountComponent(CustomIdsSpec);
    await nextTick();
    const tokenInput = customMounted.container.querySelector<HTMLInputElement>("#api-token")!;
    expect(splitTokens(tokenInput.getAttribute("aria-describedby"))).toEqual([
      "token-help",
      "token-err",
    ]);
    expect(customMounted.container.querySelector("#token-help")).not.toBeNull();
    expect(customMounted.container.querySelector("#token-err")).not.toBeNull();
    customMounted.unmount();
  });
});
