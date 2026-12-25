<script setup lang="ts">
import type { ClassValue } from "clsx";
import { Eye, EyeOff, X } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { cloneVNode, computed, h, ref, type Slots, useId, useSlots, vModelText } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import FieldError from "./FieldError.vue";
import { cn } from "./utils";

const FIELD_CONTROL_CLASSES = [
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:w-full",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:min-w-0",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:max-w-full",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:min-h-[42px]",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:px-2.5",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:py-2",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:border",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:border-(--control-edge)",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:rounded-[2px]",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:bg-paper",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:text-ink",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:transition-colors",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:duration-180",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select)]:ease-out",
  "[&_:is(input:not([type=checkbox]):not([type=radio]),textarea,select):focus]:border-secondary",
  "[&_:is(input,textarea,select)[aria-invalid=true]]:border-danger-accent",
  "[&_:is(input,textarea,select)[aria-invalid=true]:focus]:border-danger-accent",
  "[&_textarea]:resize-y",
  "[&_textarea]:min-h-[88px]",
];

const props = defineProps<{
  type?: "search" | "password" | "text";
  passwordToggle?: boolean;
  disabled?: boolean;
  readonly?: boolean;
  label?: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  class?: ClassValue;
}>();

defineOptions({ inheritAttrs: false });
const fallbackId = useId();
const model = defineModel<string>();
const { locale } = storeToRefs(useSiteStore());
const revealed = ref(false);
const slots = useSlots();
const resolvedHintId = computed(
  () => props.hintId ?? (props.htmlFor ? `${props.htmlFor}-hint` : undefined),
);
const resolvedErrorId = computed(
  () => props.errorId ?? (props.htmlFor ? `${props.htmlFor}-error` : undefined),
);

// Preserve native v-model, refs and listeners on existing slotted controls.
function FieldControl(_: unknown, { slots: fallback }: { slots: Slots }) {
  const nodes = slots.default?.() ?? fallback.default!();
  const input = nodes[0];
  if (nodes.length !== 1 || input?.type !== "input") return nodes;
  const attrs = input.props ?? {};
  const search = attrs.type === "search";
  if (!search && !(attrs.type === "password" && props.passwordToggle)) return nodes;

  const value = slots.default
    ? (input.dirs?.find(({ dir }) => dir === vModelText)?.value ?? attrs.value)
    : model.value;
  const disabled = attrs.disabled === "" || attrs.disabled;
  const readonly = attrs.readonly === "" || attrs.readonly;
  const showButton = !search || (Boolean(value) && !disabled && !readonly);
  const control = cloneVNode(input, {
    type: !search && revealed.value ? "text" : attrs.type,
    class: cn(
      showButton && "pr-10!",
      search &&
        "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none",
    ),
  });
  const label = search ? "clearSearch" : revealed.value ? "hidePassword" : "showPassword";
  return h("div", { class: "relative min-w-0" }, [
    control,
    showButton &&
      h(
        "button",
        {
          type: "button",
          class:
            "absolute inset-y-0 right-0 grid w-10 place-items-center text-secondary hover:text-ink",
          disabled,
          "aria-label": t(locale.value, label),
          "aria-pressed": search ? undefined : revealed.value,
          onClick() {
            if (!search) {
              revealed.value = !revealed.value;
              return;
            }
            const el = control.el as HTMLInputElement;
            el.value = "";
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.focus();
          },
        },
        [h(search ? X : revealed.value ? EyeOff : Eye, { size: 15, "aria-hidden": true })],
      ),
  ]);
}
</script>

<template>
  <div
    v-bind="props.type ? {} : $attrs"
    :class="
      cn(
        'grid gap-2 content-start min-w-0',
        FIELD_CONTROL_CLASSES,
        props.spanAll && 'col-span-full',
        props.class,
      )
    "
  >
    <label
      v-if="props.htmlFor"
      :for="props.htmlFor"
      class="inline-flex items-center text-[14px] text-secondary font-ui-medium [&>svg]:me-[5px]"
    >
      <slot name="label">{{ props.label }}</slot>
      <span v-if="props.required" aria-hidden="true" class="ms-1">*</span>
    </label>
    <span
      v-else
      class="inline-flex items-center text-[14px] text-secondary font-ui-medium [&>svg]:me-[5px]"
    >
      <slot name="label">{{ props.label }}</slot>
    </span>
    <FieldControl v-if="props.type || slots.default">
      <input
        v-bind="$attrs"
        :id="props.htmlFor ?? ($attrs.id as string | undefined) ?? fallbackId"
        v-model="model"
        :type="props.type"
        :disabled="props.disabled"
        :readonly="props.readonly"
        :required="props.required"
        :aria-invalid="props.error ? true : undefined"
        :aria-describedby="
          [props.hint && resolvedHintId, props.error && resolvedErrorId]
            .filter(Boolean)
            .join(' ') || undefined
        "
      >
    </FieldControl>
    <span
      v-if="props.hint || slots.hint"
      :id="resolvedHintId"
      class="text-metadata font-sans text-[13px] leading-[1.65] font-ui-regular tabular-nums tracking-normal"
    >
      <slot name="hint">{{ props.hint }}</slot>
    </span>
    <FieldError v-if="props.error" :id="resolvedErrorId">{{ props.error }}</FieldError>
  </div>
</template>
