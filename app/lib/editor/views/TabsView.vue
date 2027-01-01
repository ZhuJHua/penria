<script setup lang="ts">
import { ArrowLeft, ArrowRight, Pencil, Plus, X } from "@lucide/vue";
import { Icon, IconButton, Input } from "@penria/ui";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { storeToRefs } from "pinia";
import { type Component, computed, nextTick, ref } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { activeTabKey } from "../active-tab";
import { useEditorContext } from "../context";
import { editNode } from "../node-view";
import NodeBar from "./NodeBar.vue";

const props = defineProps(nodeViewProps);
const { locale } = storeToRefs(useSiteStore());
const { editable } = useEditorContext();
const listRef = ref<HTMLElement | null>(null);
const renaming = ref<{ index: number; label: string } | null>(null);

// Tiptap first renders before plugins exist, hence without decorations.
const activeIndex = computed<number>(
  () => props.decorations.find(({ spec }) => spec.activeIndex !== undefined)?.spec.activeIndex ?? 0,
);
const labels = computed(() =>
  props.node.children.map((panel, i) => panel.attrs.label || fallback(i)),
);

const actions = computed<{ label: string; icon: Component; disabled?: boolean; run: () => void }[]>(
  () => [
    { label: t(locale.value, "editorTabsAdd"), icon: Plus, run: addTab },
    { label: t(locale.value, "editorRenameTab"), icon: Pencil, run: toggleRename },
    {
      label: t(locale.value, "editorTabsMoveLeft"),
      icon: ArrowLeft,
      disabled: activeIndex.value === 0,
      run: () => moveActive(-1),
    },
    {
      label: t(locale.value, "editorTabsMoveRight"),
      icon: ArrowRight,
      disabled: activeIndex.value === props.node.childCount - 1,
      run: () => moveActive(1),
    },
    {
      label: t(locale.value, "editorTabsDelete"),
      icon: X,
      disabled: props.node.childCount === 1,
      run: deleteActive,
    },
  ],
);

function fallback(index: number) {
  return `Tab ${index + 1}`;
}

function panelPos(tabs: ProseMirrorNode, pos: number, index: number): number {
  return tabs.children.slice(0, index).reduce((sum, panel) => sum + panel.nodeSize, pos + 1);
}

function activate(index: number) {
  editNode(props, (tr, tabs, pos) => tr.setMeta(activeTabKey, panelPos(tabs, pos, index)));
}

function addTab() {
  commitRename();
  editNode(props, (tr, tabs, pos) => {
    const end = pos + tabs.nodeSize - 1;
    const label = fallback(tabs.childCount);
    tr.insert(end, tabs.child(0).type.createAndFill({ label })!).setMeta(activeTabKey, end);
  });
}

function moveActive(step: -1 | 1) {
  commitRename();
  const leftIndex = Math.min(activeIndex.value, activeIndex.value + step);
  editNode(props, (tr, tabs, pos) => {
    const left = tabs.child(leftIndex);
    const right = tabs.child(leftIndex + 1);
    const from = panelPos(tabs, pos, leftIndex);
    tr.replaceWith(from, from + left.nodeSize + right.nodeSize, [right, left]).setMeta(
      activeTabKey,
      step === 1 ? from + right.nodeSize : from,
    );
  });
}

function deleteActive() {
  renaming.value = null;
  const index = activeIndex.value;
  editNode(props, (tr, tabs, pos) => {
    const from = panelPos(tabs, pos, index);
    const next = panelPos(tabs, pos, Math.max(0, index - 1));
    tr.delete(from, from + tabs.child(index).nodeSize).setMeta(activeTabKey, next);
  });
}

function startRename(index: number) {
  if (!editable.value) return;
  activate(index);
  renaming.value = { index, label: labels.value[index]! };
}

function commitRename() {
  const edit = renaming.value;
  if (!edit) return;
  renaming.value = null;
  const label = edit.label.trim();
  if (!label || label === labels.value[edit.index]) return;
  editNode(props, (tr, tabs, pos) => {
    const { attrs } = tabs.child(edit.index);
    tr.setNodeMarkup(panelPos(tabs, pos, edit.index), undefined, { ...attrs, label });
  });
}

function toggleRename() {
  if (renaming.value) finishRename(commitRename);
  else startRename(activeIndex.value);
}

function finishRename(finish: () => void) {
  finish();
  focusActiveTab();
}

function cancelRename() {
  renaming.value = null;
}

function focusActiveTab() {
  void nextTick(() => listRef.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
}

function handleListKeydown(event: KeyboardEvent) {
  if (renaming.value) return;
  const last = props.node.childCount - 1;
  const targets: Record<string, number> = {
    ArrowRight: activeIndex.value === last ? 0 : activeIndex.value + 1,
    ArrowLeft: activeIndex.value === 0 ? last : activeIndex.value - 1,
    Home: 0,
    End: last,
  };
  const next = targets[event.key];
  if (next === undefined) return;
  event.preventDefault();
  activate(next);
  focusActiveTab();
}

function handleRenameKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === "Enter" || event.key === "Escape") {
    event.preventDefault();
    finishRename(event.key === "Enter" ? commitRename : cancelRename);
  } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
    commitRename();
  }
}

function selectText(input: HTMLInputElement) {
  input.focus();
  input.select();
}
</script>

<template>
  <NodeViewWrapper class="editor-tabs article-tabs" data-tabs-ready="">
    <NodeBar class="tabs-bar py-0.5">
      <div ref="listRef" class="tabs-list" role="tablist" @keydown="handleListKeydown">
        <template v-for="(label, index) in labels" :key="index">
          <Input
            v-if="renaming?.index === index"
            v-model="renaming.label"
            class="w-30 min-h-8 self-center"
            size="compact"
            :aria-label="t(locale, 'editorTabsRename')"
            @keydown="handleRenameKeydown"
            @blur="commitRename"
            @vue:mounted="selectText($event.el as HTMLInputElement)"
          />
          <button
            v-else
            type="button"
            class="tab-btn"
            role="tab"
            :aria-selected="index === activeIndex"
            :tabindex="index === activeIndex ? 0 : -1"
            @click="activate(index)"
            @dblclick="startRename(index)"
          >
            {{ label }}
          </button>
        </template>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        <IconButton
          v-for="action in actions"
          :key="action.label"
          variant="toolbar"
          size="xs"
          :label="action.label"
          :disabled="!editable || action.disabled"
          @click="action.run"
        >
          <Icon :icon="action.icon" />
        </IconButton>
      </div>
    </NodeBar>
    <NodeViewContent class="editor-tabs-panels" />
  </NodeViewWrapper>
</template>
