<script lang="ts">
import { cn, overlayPanelVariants, tv } from "./tv";

const dateFieldShellStyles = tv({
  slots: {
    field: "flex flex-1 min-w-0 items-center overflow-x-auto no-scrollbar tabular-nums",
    literal: "shrink-0 text-metadata select-none",
    actions: "inline-flex shrink-0 items-center",
    popover: [overlayPanelVariants(), "p-3"],
  },
  variants: {
    granularity: {
      day: {},
      minute: {
        field: "text-meta",
      },
    },
  },
});
</script>

<script setup lang="ts">
import type { DateValue } from "@internationalized/date";
import { Calendar as CalendarIcon, X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  DateFieldInput,
  DateFieldRoot,
  injectFieldRootContext,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from "reka-ui";
import { computed, nextTick, ref } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { SegmentWatcher } from "./date-field-shared";
import { type UiClassValue, useFieldControlId } from "./field-utils";
import Icon from "./Icon.vue";
import { controlStyles } from "./tv";

const props = withDefaults(
  defineProps<{
    modelValue: DateValue | undefined;
    hasValue: boolean;
    minValue?: DateValue;
    maxValue?: DateValue;
    locale: string;
    granularity: "day" | "minute";
    hourCycle?: 12 | 24;
    id?: string;
    name?: string;
    disabled?: boolean;
    readonly?: boolean;
    required?: boolean;
    invalid?: boolean;
    describedBy?: string;
    clearable?: boolean;
    clearLabel?: string;
    openCalendarLabel?: string;
    size?: "default" | "compact";
    class?: UiClassValue;
  }>(),
  {
    clearable: true,
    invalid: undefined,
    size: "default",
  },
);

const open = defineModel<boolean>("open", { default: false });

const emit = defineEmits<{
  "update:modelValue": [value: DateValue | undefined];
  incompleteChange: [incomplete: boolean];
  clear: [];
}>();

const { locale: siteLocale } = storeToRefs(useSiteStore());
const fieldContext = injectFieldRootContext(null);
const resolvedId = useFieldControlId(() => props.id);

const resetKey = ref(0);
const incomplete = ref(false);
const shellRef = ref<HTMLElement | null>(null);

const baseControl = computed(() => controlStyles({ size: props.size, dateShell: true }));
const styles = computed(() => dateFieldShellStyles({ granularity: props.granularity }));

const isDisabled = computed(() => Boolean(props.disabled || fieldContext?.disabled.value));
const isInvalid = computed(() => props.invalid ?? fieldContext?.invalid.value ?? false);

const showClear = computed(
  () =>
    props.clearable && !isDisabled.value && !props.readonly && (props.hasValue || incomplete.value),
);

function setIncomplete(next: boolean) {
  if (incomplete.value === next) return;
  incomplete.value = next;
  emit("incompleteChange", next);
}

function handleFieldUpdate(value: DateValue | undefined) {
  if (value) setIncomplete(false);
  emit("update:modelValue", value);
}

async function handleClear() {
  if (isDisabled.value || props.readonly) return;
  setIncomplete(false);
  emit("clear");
  resetKey.value += 1;
  await nextTick();
  shellRef.value?.querySelector<HTMLElement>("[data-date-segment]")?.focus();
}

defineExpose({ setIncomplete });
</script>

<template>
  <PopoverRoot v-model:open="open" :modal="false">
    <div
      ref="shellRef"
      data-control=""
      data-date-shell=""
      :data-disabled="isDisabled ? '' : undefined"
      :data-invalid="isInvalid ? '' : undefined"
      :class="cn(baseControl.shell(), props.class)"
    >
      <DateFieldRoot
        :key="resetKey"
        v-slot="{ segments }"
        :id="resolvedId"
        :name="props.name"
        :model-value="props.modelValue"
        :min-value="props.minValue"
        :max-value="props.maxValue"
        :locale="props.locale"
        :granularity="props.granularity"
        :hour-cycle="props.hourCycle"
        :disabled="isDisabled"
        :readonly="props.readonly"
        :required="props.required"
        :aria-invalid="isInvalid ? 'true' : undefined"
        :aria-describedby="props.describedBy"
        :class="styles.field()"
        @update:model-value="handleFieldUpdate"
      >
        <SegmentWatcher :segments="segments" :on-incomplete-change="setIncomplete" />
        <template v-for="(item, index) in segments" :key="`${item.part}-${index}`">
          <DateFieldInput
            v-if="item.part === 'literal'"
            :part="item.part"
            :class="styles.literal({ class: item.value.trim() === '' ? 'px-0.5' : 'px-0' })"
          >
            {{ item.value }}
          </DateFieldInput>
          <DateFieldInput
            v-else
            :part="item.part"
            data-date-segment=""
            :class="baseControl.dateSegment()"
          >
            {{ item.value }}
          </DateFieldInput>
        </template>
      </DateFieldRoot>

      <div :class="styles.actions()">
        <button
          v-if="showClear"
          type="button"
          data-control-action=""
          :class="baseControl.action()"
          :aria-label="props.clearLabel ?? t(siteLocale, 'clearValue')"
          @click="handleClear"
        >
          <Icon :icon="X" :size="14" />
        </button>

        <PopoverTrigger
          type="button"
          data-control-action=""
          :class="baseControl.action()"
          :disabled="isDisabled || props.readonly"
          :aria-label="props.openCalendarLabel ?? t(siteLocale, 'openCalendar')"
        >
          <Icon :icon="CalendarIcon" :size="15" />
        </PopoverTrigger>
      </div>
    </div>

    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="end"
        :side-offset="6"
        :collision-padding="8"
        data-popover-content=""
        :class="styles.popover()"
      >
        <slot name="popover" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
