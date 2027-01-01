<script setup lang="ts">
import { Select } from "@penria/ui";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { CODE_LANGUAGES } from "#shared/editor/tiptap";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useEditorContext } from "../context";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable } = useEditorContext();

const language = computed<string | null>(() => props.node.attrs.language || null);
const options = computed(() => {
  const known: { value: string; label: string }[] = CODE_LANGUAGES.filter((lang) => lang.value);
  const current = language.value;
  return current === null || known.some((lang) => lang.value === current)
    ? known
    : [...known, { value: current, label: current }];
});
</script>

<template>
  <NodeViewWrapper class="editor-code">
    <NodeBar class="border-b border-hairline py-1 pe-2.5 ps-3.5 font-sans text-meta text-metadata">
      <span class="min-w-0 wrap-anywhere">
        {{ node.attrs.filename || t(locale, "editorToolCodeBlock") }}
      </span>
      <Select
        class="w-auto min-w-32 min-h-7 text-caption"
        size="compact"
        monospace
        :model-value="language"
        :options="options"
        :empty-label="t(locale, 'editorCodePlainText')"
        :aria-label="t(locale, 'editorCodeLanguage')"
        :disabled="!editable"
        @update:model-value="updateAttributes({ language: $event })"
      />
    </NodeBar>
    <pre><NodeViewContent
      as="code"
      :class="language ? `language-${language}` : undefined"
      :style="{ whiteSpace: 'inherit' }"
    /></pre>
  </NodeViewWrapper>
</template>
