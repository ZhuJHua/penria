<script lang="ts">
import { cn, overlayPanelVariants, tv } from "../tv";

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
import {
  DateFieldInput,
  DateFieldRoot,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from "reka-ui";
import { computed, nextTick, ref } from "vue";
import { useUiLabel } from "../config";
import { SegmentWatcher } from "../date-field";
import { type FieldControlProps, type UiClassValue, useFieldControl } from "../field";
import { controlStyles } from "../tv";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<
    FieldControlProps & {
      modelValue: DateValue | undefined;
      hasValue: boolean;
      minValue?: DateValue;
      maxValue?: DateValue;
      granularity: "day" | "minute";
      hourCycle?: 12 | 24;
      readonly?: boolean;
      clearable: boolean;
      size: "default" | "compact";
      class?: UiClassValue;
    }
  >(),
  { invalid: undefined },
);

const open = defineModel<boolean>("open", { default: false });

const emit = defineEmits<{
  "update:modelValue": [value: DateValue | undefined];
  incompleteChange: [incomplete: boolean];
  clear: [];
}>();

const clearLabel = useUiLabel("clearValue");
const openCalendarLabel = useUiLabel("openCalendar");
const field = useFieldControl(props);

const resetKey = ref(0);
const incomplete = ref(false);
const shellRef = ref<HTMLElement | null>(null);

const baseControl = computed(() => controlStyles({ size: props.size, dateShell: true }));
const styles = computed(() => dateFieldShellStyles({ granularity: props.granularity }));

const showClear = computed(
  () =>
    props.clearable && !field.disabled && !props.readonly && (props.hasValue || incomplete.value),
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
  emit("clear");
  reset();
  await nextTick();
  focus();
}

function focus() {
  shellRef.value?.querySelector<HTMLElement>("[data-date-segment]")?.focus();
}

function reset() {
  setIncomplete(false);
  resetKey.value += 1;
}

defineSlots<{
  popover: (props: { disabled: boolean }) => unknown;
}>();

defineExpose({ setIncomplete, focus, reset });
</script>

<template>
  <PopoverRoot v-model:open="open" :modal="false">
    <div
      ref="shellRef"
      data-control=""
      data-date-shell=""
      :data-disabled="field.disabled ? '' : undefined"
      :data-invalid="field.invalid ? '' : undefined"
      :class="cn(baseControl.shell(), props.class)"
    >
      <DateFieldRoot
        :key="resetKey"
        v-slot="{ segments }"
        :id="field.id"
        :name="props.name"
        :model-value="props.modelValue"
        :min-value="props.minValue"
        :max-value="props.maxValue"
        :granularity="props.granularity"
        :hour-cycle="props.hourCycle"
        :disabled="field.disabled"
        :readonly="props.readonly"
        :required="field.required"
        :aria-invalid="field.invalid ? 'true' : undefined"
        :aria-describedby="field.describedBy"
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
          :aria-label="clearLabel"
          @click="handleClear"
        >
          <Icon :icon="X" :size="14" />
        </button>

        <PopoverTrigger
          type="button"
          data-control-action=""
          :class="baseControl.action()"
          :disabled="field.disabled || props.readonly"
          :aria-label="openCalendarLabel"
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
        <slot name="popover" :disabled="field.disabled || props.readonly" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
