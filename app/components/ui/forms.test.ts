// @vitest-environment happy-dom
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
import SegmentedControl from "./SegmentedControl.vue";
import Select from "./Select.vue";
import Switch from "./Switch.vue";
import Textarea from "./Textarea.vue";
import { mountComponent, renderSsr } from "./test-sfc-harness";

const CHOICE_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
] as const;

interface LabelableCase {
  name: string;
  render: () => VNode;
  getAriaTarget?: (container: HTMLElement) => HTMLElement | null;
}

const LABELABLE_CASES: readonly LabelableCase[] = [
  { name: "Input", render: () => h(Input, { modelValue: "hello" }) },
  {
    name: "Input (with affix)",
    render: () => h(Input, { modelValue: "slug" }, { prefix: () => "/posts/" }),
  },
  { name: "Textarea", render: () => h(Textarea, { modelValue: "notes" }) },
  { name: "Select", render: () => h(Select, { modelValue: "public", options: CHOICE_OPTIONS }) },
  { name: "NumberInput", render: () => h(NumberInput, { modelValue: 5 }) },
  {
    name: "DatePicker",
    render: () => h(DatePicker, { modelValue: "2026-05-15", locale: "en-US" }),
    getAriaTarget: (c) => c.querySelector<HTMLElement>('[role="group"]'),
  },
  {
    name: "DateTimePicker",
    render: () => h(DateTimePicker, { modelValue: "2026-05-15T18:30", locale: "en-US" }),
    getAriaTarget: (c) => c.querySelector<HTMLElement>('[role="group"]'),
  },
  { name: "Checkbox", render: () => h(Checkbox, { modelValue: false }) },
  { name: "Checkline", render: () => h(Checkline, { modelValue: true, label: "Agree" }) },
  { name: "Switch (standalone)", render: () => h(Switch, { modelValue: false }) },
  {
    name: "Switch (with label)",
    render: () => h(Switch, { modelValue: true, label: "Enable notifications" }),
  },
  {
    name: "FilePicker",
    render: () => h(FilePicker, { label: "Choose" }),
    getAriaTarget: (c) => c.querySelector<HTMLElement>("button"),
  },
  { name: "PasswordInput", render: () => h(PasswordInput, { modelValue: "secret" }) },
  { name: "SearchInput", render: () => h(SearchInput, { modelValue: "query" }) },
];

interface GroupCase {
  name: string;
  role: "radiogroup" | "group";
  render: () => VNode;
}

const GROUP_CASES: readonly GroupCase[] = [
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

function splitTokens(raw: string | null | undefined): string[] {
  return raw ? raw.trim().split(/\s+/).filter(Boolean) : [];
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("Field.vue & Form Controls SSR + DOM wiring", () => {
  it.each(LABELABLE_CASES)(
    "wires auto-generated and explicit htmlFor control IDs + ARIA state across SSR and DOM for $name",
    async ({ name, render, getAriaTarget }) => {
      const customId = `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

      for (const htmlFor of [undefined, customId]) {
        const Spec = defineComponent({
          render: () =>
            h(
              Field,
              { label: "Field Label", htmlFor, hint: "Helpful hint", error: "Validation error" },
              render,
            ),
        });

        const ssrDoc = new DOMParser().parseFromString(await renderSsr(Spec), "text/html");
        const ssrLabel = ssrDoc.querySelector<HTMLLabelElement>("label[for]")!;
        expect(ssrLabel).not.toBeNull();
        const ssrFor = ssrLabel.getAttribute("for")!;
        if (htmlFor) expect(ssrFor).toBe(htmlFor);
        expect(ssrLabel.id).toBe(`${ssrFor}-label`);
        expect(ssrDoc.querySelector(`[id="${ssrFor}"]`)).not.toBeNull();
        expect(ssrDoc.querySelector(`[id="${ssrFor}-hint"]`)).not.toBeNull();
        expect(ssrDoc.querySelector(`[id="${ssrFor}-error"]`)).not.toBeNull();
        expect(ssrDoc.querySelector('[aria-invalid="true"]')).not.toBeNull();

        const mounted = mountComponent(Spec);
        await nextTick();
        await nextTick();

        const label = mounted.container.querySelector("label")!;
        const domId = label.getAttribute("for")!;
        if (htmlFor) expect(domId).toBe(htmlFor);
        expect(label.id).toBe(`${domId}-label`);
        expect(mounted.container.querySelector(`[id="${domId}"]`)).not.toBeNull();
        expect(mounted.container.querySelector(`[id="${domId}-hint"]`)).not.toBeNull();
        expect(mounted.container.querySelector(`[id="${domId}-error"]`)).not.toBeNull();

        const ariaTarget = getAriaTarget
          ? getAriaTarget(mounted.container)
          : mounted.container.querySelector<HTMLElement>(`[id="${domId}"]`);
        expect(ariaTarget).not.toBeNull();
        expect(ariaTarget!.getAttribute("aria-invalid")).toBe("true");
        expect(ariaTarget!.closest("[data-invalid]")).not.toBeNull();
        const describedBy = splitTokens(ariaTarget!.getAttribute("aria-describedby"));
        expect(describedBy).toContain(`${domId}-hint`);
        expect(describedBy).toContain(`${domId}-error`);

        mounted.unmount();
      }
    },
  );

  it.each(GROUP_CASES)(
    "renders <span id='...-label'> with zero dangling <label for> and wires ARIA + invalid/disabled state on $name",
    async ({ name, role, render }) => {
      const customId = `group-${name.toLowerCase()}`;

      for (const htmlFor of [undefined, customId]) {
        const Spec = defineComponent({
          render: () =>
            h(
              Field,
              {
                label: "Group Label",
                htmlFor,
                hint: "Group hint",
                error: "Group error",
                disabled: true,
              },
              render,
            ),
        });

        const ssrDoc = new DOMParser().parseFromString(await renderSsr(Spec), "text/html");
        const ssrLabel = ssrDoc.querySelector<HTMLElement>('span[id$="-label"]')!;
        expect(ssrLabel).not.toBeNull();
        expect(ssrLabel.textContent?.trim()).toBe("Group Label");
        expect(ssrLabel.getAttribute("for")).toBeNull();
        const ssrBaseId = ssrLabel.id.replace(/-label$/, "");
        if (htmlFor) expect(ssrBaseId).toBe(htmlFor);
        expect(ssrDoc.querySelector(`label[for="${ssrBaseId}"]`)).toBeNull();

        const ssrGroup = ssrDoc.querySelector<HTMLElement>(`[role="${role}"]`)!;
        expect(ssrGroup.getAttribute("aria-labelledby")).toBe(ssrLabel.id);
        expect(ssrGroup.getAttribute("aria-invalid")).toBe("true");
        expect(ssrGroup.hasAttribute("data-invalid")).toBe(true);
        expect(splitTokens(ssrGroup.getAttribute("aria-describedby"))).toEqual([
          `${ssrBaseId}-hint`,
          `${ssrBaseId}-error`,
        ]);

        const mounted = mountComponent(Spec);
        await nextTick();
        await nextTick();

        // Every <label for="..."> (e.g. RadioGroup option labels) must resolve to an existing element.
        for (const lbl of mounted.container.querySelectorAll("label[for]")) {
          const targetId = lbl.getAttribute("for")!;
          expect(mounted.container.querySelector(`[id="${targetId}"]`)).not.toBeNull();
        }
        if (name === "SegmentedControl") {
          expect(mounted.container.querySelector("label")).toBeNull();
        }

        const group = mounted.container.querySelector<HTMLElement>(`[role="${role}"]`)!;
        expect(group).not.toBeNull();
        const labelId = group.getAttribute("aria-labelledby")!;
        expect(labelId).toMatch(/-label$/);
        const domBaseId = labelId.replace(/-label$/, "");
        if (htmlFor) expect(domBaseId).toBe(htmlFor);

        const labelEl = mounted.container.querySelector<HTMLElement>(`[id="${labelId}"]`)!;
        expect(labelEl).not.toBeNull();
        expect(labelEl.tagName).toBe("SPAN");
        expect(labelEl.getAttribute("for")).toBeNull();

        expect(group.getAttribute("aria-invalid")).toBe("true");
        expect(group.hasAttribute("data-invalid")).toBe(true);
        const describedBy = splitTokens(group.getAttribute("aria-describedby"));
        expect(describedBy).toContain(`${domBaseId}-hint`);
        expect(describedBy).toContain(`${domBaseId}-error`);

        const buttons = [...group.querySelectorAll<HTMLButtonElement>("button")];
        expect(buttons.length).toBeGreaterThan(0);
        for (const btn of buttons) {
          expect(btn.disabled).toBe(true);
          expect(btn.className).toContain("border-danger-accent");
        }

        mounted.unmount();
      }
    },
  );

  it("supports standalone SegmentedControl label, dynamic htmlFor updates, custom hintId/errorId, and labelless Field", async () => {
    const standalone = mountComponent({
      render: () =>
        h(SegmentedControl, {
          groupId: "standalone-seg",
          label: "Theme mode",
          modelValue: "public",
          options: CHOICE_OPTIONS,
        }),
    });
    await nextTick();
    const standaloneGroup = standalone.container.querySelector<HTMLElement>('[role="group"]')!;
    expect(standaloneGroup.getAttribute("aria-label")).toBe("Theme mode");
    expect(standaloneGroup.getAttribute("aria-labelledby")).toBeNull();
    standalone.unmount();

    const htmlFor = ref<string | undefined>("slug-initial");
    const DynamicSpec = defineComponent({
      setup() {
        return () =>
          h(
            Field,
            { label: "Post Slug", htmlFor: htmlFor.value, hint: "URL segment", error: "Taken" },
            () => h(Input, { modelValue: "hello" }),
          );
      },
    });

    const mounted = mountComponent(DynamicSpec);
    await nextTick();
    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("slug-initial");
    expect(
      splitTokens(
        mounted.container.querySelector("#slug-initial")?.getAttribute("aria-describedby"),
      ),
    ).toEqual(["slug-initial-hint", "slug-initial-error"]);

    htmlFor.value = "slug-updated";
    await nextTick();
    expect(mounted.container.querySelector("label")?.getAttribute("for")).toBe("slug-updated");
    expect(
      splitTokens(
        mounted.container.querySelector("#slug-updated")?.getAttribute("aria-describedby"),
      ),
    ).toEqual(["slug-updated-hint", "slug-updated-error"]);

    htmlFor.value = undefined;
    await nextTick();
    const fallbackFor = mounted.container.querySelector("label")?.getAttribute("for") ?? "";
    expect(fallbackFor).toBeTruthy();
    expect(mounted.container.querySelector(`[id="${fallbackFor}"]`)).not.toBeNull();
    mounted.unmount();

    const customMounted = mountComponent({
      render: () =>
        h(
          Field,
          {
            htmlFor: "api-token",
            hint: "Keep secret",
            hintId: "token-help",
            error: "Expired",
            errorId: "token-err",
          },
          () => h(Input, { modelValue: "" }),
        ),
    });
    await nextTick();
    expect(customMounted.container.querySelector("label")).toBeNull();
    expect(
      splitTokens(
        customMounted.container.querySelector("#api-token")?.getAttribute("aria-describedby"),
      ),
    ).toEqual(["token-help", "token-err"]);
    customMounted.unmount();
  });
});
