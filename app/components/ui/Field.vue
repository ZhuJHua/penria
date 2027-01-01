<script lang="ts">
import { injectFieldRootContext } from "reka-ui";
import {
  Comment,
  computed,
  defineComponent,
  Fragment,
  isVNode,
  type SlotsType,
  shallowRef,
  Text,
} from "vue";
import { mergeAriaIds, provideFieldBridgeContext, type UiClassValue } from "./field-utils";
import { cn, tv } from "./tv";

export interface FieldControlAttrs {
  id: string;
  disabled?: boolean;
  readonly?: boolean;
  required?: boolean;
  "aria-invalid"?: "true";
  "aria-describedby"?: string;
}

export interface FieldSlotProps {
  id: string;
  invalid: boolean;
  describedBy: string | undefined;
  controlAttrs: FieldControlAttrs;
}

const fieldStyles = tv({
  slots: {
    root: "grid gap-2 content-start min-w-0",
    label: "inline-flex items-center text-control text-secondary font-ui-medium [&>svg]:me-[5px]",
    requiredMark: "ms-1",
    hint: "text-metadata font-sans text-meta leading-[1.65] font-ui-regular tabular-nums tracking-normal",
  },
  variants: {
    spanAll: {
      true: {
        root: "col-span-full",
      },
    },
  },
});

const NON_CONTROL_CONTAINERS = new Set(["div", "span", "p", "section", "fieldset", "label"]);
const NATIVE_CONTROL_TAGS = new Set(["input", "textarea", "select"]);

function extractExplicitControlId(nodes: unknown, fallbackFieldId: string): string | undefined {
  if (!Array.isArray(nodes)) return undefined;
  for (const raw of nodes) {
    if (!isVNode(raw) || raw.type === Comment || raw.type === Text) continue;
    const rawId = raw.props?.id;
    const explicitId =
      typeof rawId === "string" && rawId.length > 0 && rawId !== fallbackFieldId
        ? rawId
        : undefined;
    if (typeof raw.type === "string") {
      if (NATIVE_CONTROL_TAGS.has(raw.type) && explicitId) return explicitId;
      if (NON_CONTROL_CONTAINERS.has(raw.type) && Array.isArray(raw.children)) {
        const nested = extractExplicitControlId(raw.children, fallbackFieldId);
        if (nested) return nested;
      }
      continue;
    }
    if (raw.type === Fragment) {
      const nested = extractExplicitControlId(raw.children, fallbackFieldId);
      if (nested) return nested;
      continue;
    }
    if ((typeof raw.type === "object" || typeof raw.type === "function") && explicitId) {
      return explicitId;
    }
  }
  return undefined;
}

const FieldContextBridge = defineComponent({
  name: "PenriaFieldContextBridge",
  props: {
    htmlFor: { type: String, default: undefined },
    hintId: { type: String, default: undefined },
    errorId: { type: String, default: undefined },
    hasHint: { type: Boolean, required: true },
    isInvalid: { type: Boolean, required: true },
    disabled: { type: Boolean, default: undefined },
    readonly: { type: Boolean, default: undefined },
    required: { type: Boolean, default: undefined },
  },
  slots: Object as SlotsType<{
    label?: (props: { id: string }) => unknown;
    default?: (props: FieldSlotProps) => unknown;
    footer?: (props: { hintId: string; errorId: string }) => unknown;
  }>,
  setup(bridgeProps, { slots: bridgeSlots }) {
    const fieldContext = injectFieldRootContext();
    const directControlIds = shallowRef<ReadonlyMap<symbol, string>>(new Map());
    let slotDetectedId: string | undefined;

    function registerDirectControlId(token: symbol, id: string | undefined) {
      const current = directControlIds.value;
      if (id === undefined) {
        if (!current.has(token)) return;
        const next = new Map(current);
        next.delete(token);
        directControlIds.value = next;
        return;
      }
      if (current.get(token) === id) return;
      const next = new Map(current);
      next.set(token, id);
      directControlIds.value = next;
    }

    const firstRegisteredDirectId = computed<string | undefined>(() => {
      for (const value of directControlIds.value.values()) {
        return value;
      }
      return undefined;
    });

    const resolveActiveId = (): string =>
      bridgeProps.htmlFor ??
      firstRegisteredDirectId.value ??
      slotDetectedId ??
      fieldContext.fieldId.value;

    const resolveDescribedBy = (id: string): string | undefined =>
      mergeAriaIds(
        bridgeProps.hasHint ? (bridgeProps.hintId ?? `${id}-hint`) : undefined,
        bridgeProps.isInvalid ? (bridgeProps.errorId ?? `${id}-error`) : undefined,
        fieldContext.describedBy.value,
      );

    provideFieldBridgeContext({
      htmlFor: computed(() => bridgeProps.htmlFor),
      describedBy: computed(() => resolveDescribedBy(resolveActiveId())),
      registerDirectControlId,
    });

    return () => {
      const initialId =
        bridgeProps.htmlFor ?? firstRegisteredDirectId.value ?? fieldContext.fieldId.value;
      const initialDescribedBy = resolveDescribedBy(initialId);
      const controlNodes = bridgeSlots.default?.({
        id: initialId,
        invalid: bridgeProps.isInvalid,
        describedBy: initialDescribedBy,
        controlAttrs: {
          id: initialId,
          disabled: bridgeProps.disabled || undefined,
          readonly: bridgeProps.readonly || undefined,
          required: bridgeProps.required || undefined,
          "aria-invalid": bridgeProps.isInvalid ? "true" : undefined,
          "aria-describedby": initialDescribedBy,
        },
      });

      slotDetectedId =
        !bridgeProps.htmlFor && !firstRegisteredDirectId.value
          ? extractExplicitControlId(controlNodes, fieldContext.fieldId.value)
          : undefined;

      const finalId = resolveActiveId();
      const finalHintId = bridgeProps.hintId ?? `${finalId}-hint`;
      const finalErrorId = bridgeProps.errorId ?? `${finalId}-error`;

      return [
        bridgeSlots.label?.({ id: finalId }),
        controlNodes,
        bridgeSlots.footer?.({ hintId: finalHintId, errorId: finalErrorId }),
      ];
    };
  },
});
</script>

<script setup lang="ts">
import { FieldDescription, FieldLabel, FieldRoot, FieldError as RekaFieldError } from "reka-ui";
import { useSlots } from "vue";
import FieldError from "./FieldError.vue";

const props = defineProps<{
  disabled?: boolean;
  readonly?: boolean;
  label?: string;
  htmlFor?: string;
  name?: string;
  required?: boolean;
  hint?: string;
  hintId?: string;
  error?: string | null;
  errorId?: string;
  spanAll?: boolean;
  class?: UiClassValue;
}>();

defineSlots<{
  default?: (props: FieldSlotProps) => unknown;
  label?: () => unknown;
  hint?: () => unknown;
}>();

const slots = useSlots();
const styles = computed(() => fieldStyles({ spanAll: props.spanAll }));

const normalizedError = computed(() => props.error?.trim() ?? "");
const isInvalid = computed(() => normalizedError.value.length > 0);
const hasLabel = computed(() => Boolean(props.label || slots.label));
const hasControl = computed(() => Boolean(props.htmlFor || slots.default));
const hasHint = computed(() => Boolean(props.hint || slots.hint));
</script>

<template>
  <FieldRoot
    :name="props.name"
    :disabled="props.disabled"
    :required="props.required"
    :invalid="isInvalid"
    :class="cn(styles.root(), props.class)"
  >
    <FieldContextBridge
      :html-for="props.htmlFor"
      :hint-id="props.hintId"
      :error-id="props.errorId"
      :has-hint="hasHint"
      :is-invalid="isInvalid"
      :disabled="props.disabled"
      :readonly="props.readonly"
      :required="props.required"
    >
      <template #label="{ id }">
        <FieldLabel v-if="hasLabel && hasControl" :for="id" :class="styles.label()">
          <slot name="label">{{ props.label }}</slot>
          <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
        </FieldLabel>
        <span v-else-if="hasLabel" :class="styles.label()">
          <slot name="label">{{ props.label }}</slot>
          <span v-if="props.required" aria-hidden="true" :class="styles.requiredMark()">*</span>
        </span>
      </template>

      <template #default="controlSlotProps">
        <slot v-bind="controlSlotProps" />
      </template>

      <template #footer="{ hintId, errorId }">
        <FieldDescription
          v-if="hasHint"
          :key="hintId"
          :id="hintId"
          as="span"
          :class="styles.hint()"
        >
          <slot name="hint">{{ props.hint }}</slot>
        </FieldDescription>

        <RekaFieldError v-if="isInvalid" :key="errorId" :id="errorId" :match="true" as-child>
          <FieldError :message="normalizedError" />
        </RekaFieldError>
      </template>
    </FieldContextBridge>
  </FieldRoot>
</template>
