<script setup lang="ts">
import { SegmentedControl } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";

type Width = "50" | "75" | "100";

const props = defineProps<{
  /** The node stores no width when it fills the column. */
  modelValue: number | null;
  disabled: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: number | null];
}>();

const { locale } = storeToRefs(useSiteStore());
const OPTIONS = (["50", "75", "100"] as const).map((value) => ({ value, label: `${value}%` }));

const width = computed<Width>({
  get: () => (props.modelValue === 50 ? "50" : props.modelValue === 75 ? "75" : "100"),
  set: (value) => emit("update:modelValue", value === "100" ? null : Number(value)),
});
</script>

<template>
  <SegmentedControl
    v-model="width"
    size="compact"
    :label="t(locale, 'editorMediaWidth')"
    :options="OPTIONS"
    :disabled="props.disabled"
  />
</template>
