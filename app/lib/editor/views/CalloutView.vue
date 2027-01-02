<script setup lang="ts">
import { Select } from "@penria/ui";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { CALLOUT_VARIANTS } from "#shared/editor/tiptap";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { CALLOUT_LABELS, normalizeCalloutVariant } from "../callout";
import { useEditorContext } from "../context";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable } = useEditorContext();

const OPTIONS = CALLOUT_VARIANTS.map((value) => ({ value, label: CALLOUT_LABELS[value] }));
const variant = computed(() => normalizeCalloutVariant(props.node.attrs.variant));
</script>

<template>
  <NodeViewWrapper as="aside" :data-callout="variant">
    <NodeBar class="mb-1.5">
      <Select
        class="w-auto min-w-26 min-h-7 border-(--feedback-accent)/32 bg-paper/65 text-caption font-ui-semibold tracking-[0.05em] text-(--feedback-text) focus:border-(--feedback-accent)"
        size="compact"
        monospace
        :model-value="variant"
        :options="OPTIONS"
        :aria-label="t(locale, 'editorCalloutVariant')"
        :disabled="!editable"
        @update:model-value="updateAttributes({ variant: $event })"
      />
    </NodeBar>
    <NodeViewContent />
  </NodeViewWrapper>
</template>
