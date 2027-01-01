<script setup lang="ts">
import { Button, SegmentedControl } from "@penria/ui";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useEditorContext } from "../context";
import { editNode } from "../node-view";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable } = useEditorContext();

const options = computed(() => [
  { value: "2" as const, label: t(locale.value, "editorColumnsTwo") },
  { value: "3" as const, label: t(locale.value, "editorColumnsThree") },
]);
const count = computed(() => (props.node.attrs.cols === 3 ? "3" : "2"));

function replaceColumns(change: (columns: readonly ProseMirrorNode[]) => ProseMirrorNode[]) {
  editNode(props, (tr, node, pos) => {
    const columns = change(node.children);
    const next = node.type.create({ ...node.attrs, cols: columns.length }, columns);
    tr.replaceWith(pos, pos + node.nodeSize, next);
  });
}

function setCount(next: "2" | "3") {
  replaceColumns((columns) => {
    const { type } = columns[0]!;
    if (next === "3") return [...columns, type.createAndFill()!];
    // The third column's blocks move to the end of the second.
    const [first, second, third] = columns;
    return [first!, type.create(null, second!.content.append(third!.content))];
  });
}

const swapColumns = () => replaceColumns((columns) => [...columns].reverse());
</script>

<template>
  <NodeViewWrapper class="editor-columns article-columns">
    <NodeBar class="mb-2">
      <SegmentedControl
        size="compact"
        :label="t(locale, 'editorToolColumns')"
        :model-value="count"
        :options="options"
        :disabled="!editable"
        @update:model-value="setCount"
      />
      <Button variant="quiet" :disabled="!editable" @click="swapColumns">
        {{ t(locale, "editorColumnsSwap") }}
      </Button>
    </NodeBar>
    <NodeViewContent class="columns-grid" :data-cols="count" />
  </NodeViewWrapper>
</template>
