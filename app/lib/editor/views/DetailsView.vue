<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { Icon, IconButton } from "@penria/ui";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { ref } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useEditorContext } from "../context";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable } = useEditorContext();
const expanded = ref(true);

function toggle() {
  const { editor, node, getPos } = props;
  const summaryEnd = getPos()! + node.firstChild!.nodeSize;
  const { from } = editor.state.selection;
  // A caret left in hidden content would jump to the next block.
  if (expanded.value && from > summaryEnd && from < getPos()! + node.nodeSize) {
    editor.commands.setTextSelection(summaryEnd);
  }
  expanded.value = !expanded.value;
}
</script>

<template>
  <NodeViewWrapper class="editor-details" :data-collapsed="expanded ? undefined : ''">
    <NodeBar class="mb-1.5">
      <IconButton
        variant="toolbar"
        size="xs"
        :label="t(locale, 'editorDetailsToggle')"
        :aria-expanded="expanded"
        @click="toggle"
      >
        <Icon
          :icon="ChevronDown"
          :class="['transition-transform duration-fast ease-ink', expanded && 'rotate-180']"
        />
      </IconButton>
      <IconButton
        variant="toolbar"
        size="xs"
        :label="t(locale, 'editorDetailsDefaultOpen')"
        :tooltip="false"
        :pressed="Boolean(node.attrs.open)"
        :disabled="!editable"
        @click="updateAttributes({ open: !node.attrs.open })"
      >
        <span class="text-meta">{{ t(locale, "editorDetailsDefaultOpen") }}</span>
      </IconButton>
    </NodeBar>
    <NodeViewContent class="editor-details-inner" />
  </NodeViewWrapper>
</template>
