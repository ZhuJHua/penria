<script setup lang="ts">
import { Link2 } from "@lucide/vue";
import { Button, Dialog, Field, Icon, IconButton, Input, Toolbar } from "@penria/ui";
import type { Editor } from "@tiptap/core";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import type { EditorMediaKind } from "~/lib/editor/context";
import { computeFloatingPosition } from "~/utils/floating";
import { isSafeLinkUrl } from "~/utils/validation";
import {
  createInsertCommands,
  createMarkCommands,
  createTextBlockCommands,
  type EditorCommand,
  flattenCommands,
} from "./editor-commands";

export interface EditorMenusHandle {
  scheduleUpdate: () => void;
  handleEditorKeyDown: (event: KeyboardEvent) => boolean;
  openLinkDialog: () => void;
}

const props = withDefaults(
  defineProps<{
    editor: Editor | null;
    locale: Locale;
    disabled?: boolean;
    selectionTick?: number;
  }>(),
  {
    disabled: false,
    selectionTick: 0,
  },
);

const emit = defineEmits<{
  pickMedia: [kind: EditorMediaKind, position: number];
}>();

const bubble = ref<{ left: number; top: number } | null>(null);
const slash = ref<{
  left: number;
  top: number;
  from: number;
  to: number;
  query: string;
} | null>(null);
const slashIndex = ref(0);
const bubbleRef = ref<InstanceType<typeof Toolbar> | null>(null);
const slashRef = ref<HTMLDivElement | null>(null);
const linkOpen = ref(false);
const linkUrl = ref("");
const linkError = ref<string | null>(null);

let rafId: number | null = null;

const markCommands = computed(() => createMarkCommands(props.locale));
const slashItems = computed(() => {
  const pickMedia = (kind: EditorMediaKind, position: number) => emit("pickMedia", kind, position);
  return [
    ...createTextBlockCommands(props.locale, pickMedia),
    ...flattenCommands(createInsertCommands(props.locale, pickMedia)),
  ];
});

const filteredSlashItems = computed(() => {
  const q = slash.value?.query.trim().toLowerCase() ?? "";
  if (!q) return slashItems.value;
  return slashItems.value.filter(
    (item) => item.label.toLowerCase().includes(q) || item.keywords?.includes(q),
  );
});

function isMarkActive(name: string): boolean {
  void props.selectionTick;
  return Boolean(props.editor?.isActive(name));
}

function updateMenus() {
  const ed = props.editor;
  if (!ed || props.disabled || linkOpen.value || !ed.isEditable || !ed.isFocused || !ed.view?.dom) {
    bubble.value = null;
    slash.value = null;
    return;
  }

  const { selection } = ed.state;
  const { from, to, empty, $from } = selection;

  if (!empty && !ed.isActive("codeBlock")) {
    slash.value = null;
    try {
      const start = ed.view.coordsAtPos(from);
      const end = ed.view.coordsAtPos(to);
      const left = Math.min(start.left, end.left);
      const top = Math.min(start.top, end.top);
      const right = Math.max(start.right, end.right);
      const bottom = Math.max(start.bottom, end.bottom);
      const anchorRect = new DOMRect(
        left,
        top,
        Math.max(1, right - left),
        Math.max(1, bottom - top),
      );
      const size = {
        width: bubbleRef.value?.element?.offsetWidth || 280,
        height: bubbleRef.value?.element?.offsetHeight || 44,
      };
      bubble.value = computeFloatingPosition(anchorRect, size, {
        placement: "top-center",
        gap: 8,
        padding: 12,
        respectHeader: true,
      });
    } catch {
      bubble.value = null;
    }
    return;
  }

  bubble.value = null;

  if (empty && $from.parent.type.name === "paragraph") {
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
    const match = /(?:^|\s)\/([^\s/]*)$/.exec(textBefore);
    if (match) {
      const query = match[1] ?? "";
      const slashFrom = from - query.length - 1;
      try {
        const coords = ed.view.coordsAtPos(from);
        const anchorRect = new DOMRect(
          coords.left,
          coords.top,
          Math.max(1, coords.right - coords.left),
          Math.max(1, coords.bottom - coords.top),
        );
        const size = {
          width: slashRef.value?.offsetWidth || 240,
          height: slashRef.value?.offsetHeight || 280,
        };
        const pos = computeFloatingPosition(anchorRect, size, {
          placement: "bottom-start-flip",
          gap: 6,
          padding: 12,
          respectHeader: true,
        });
        if (!slash.value || slash.value.query !== query) {
          slashIndex.value = 0;
        }
        slash.value = { ...pos, from: slashFrom, to: from, query };
        return;
      } catch {
        slash.value = null;
        return;
      }
    }
  }
  slash.value = null;
}

function scheduleUpdate() {
  if (!import.meta.client) return;
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(() => {
    rafId = null;
    updateMenus();
  });
}

function scrollActiveSlashOptionIntoView() {
  void nextTick(() => {
    slashRef.value
      ?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  });
}

function executeSlashItem(item: EditorCommand) {
  const ed = props.editor;
  const active = slash.value;
  if (!ed || !active) return;
  ed.chain().focus().deleteRange({ from: active.from, to: active.to }).run();
  slash.value = null;
  item.run(ed);
}

function openLinkDialog() {
  const ed = props.editor;
  if (!ed) return;
  linkUrl.value = String(ed.getAttributes("link").href ?? "");
  linkError.value = null;
  bubble.value = null;
  slash.value = null;
  linkOpen.value = true;
}

function handleEditorKeyDown(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return false;
  if (event.key === "Escape" && (slash.value || bubble.value)) {
    event.preventDefault();
    slash.value = null;
    bubble.value = null;
    return true;
  }
  if (!slash.value) return false;
  const items = filteredSlashItems.value;
  if (items.length === 0) return false;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    slashIndex.value = (slashIndex.value + 1) % items.length;
    scrollActiveSlashOptionIntoView();
    return true;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    slashIndex.value = (slashIndex.value - 1 + items.length) % items.length;
    scrollActiveSlashOptionIntoView();
    return true;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    const chosen = items[slashIndex.value % items.length];
    if (chosen) executeSlashItem(chosen);
    return true;
  }
  return false;
}

async function handleSaveLink() {
  const ed = props.editor;
  if (!ed) return;
  const clean = linkUrl.value.trim();
  if (!clean) {
    linkOpen.value = false;
    await nextTick();
    ed.chain().focus().extendMarkRange("link").unsetLink().run();
    return;
  }
  if (!isSafeLinkUrl(clean)) {
    linkError.value = t(props.locale, "letterWebsiteInvalid");
    return;
  }
  linkOpen.value = false;
  await nextTick();
  ed.chain().focus().extendMarkRange("link").setLink({ href: clean }).run();
}

async function handleRemoveLink() {
  const ed = props.editor;
  linkOpen.value = false;
  if (!ed) return;
  await nextTick();
  ed.chain().focus().extendMarkRange("link").unsetLink().run();
}

watch(
  () => [props.editor, props.disabled, linkOpen.value],
  () => scheduleUpdate(),
);

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId);
});

defineExpose<EditorMenusHandle>({
  scheduleUpdate,
  handleEditorKeyDown,
  openLinkDialog,
});
</script>

<template>
  <div>
    <Teleport v-if="(bubble && editor) || (slash && filteredSlashItems.length > 0)" to="body">
      <Toolbar
        v-if="bubble && editor"
        ref="bubbleRef"
        class="fixed z-(--z-popover) max-w-[calc(100vw-24px)] bg-paper border border-hairline rounded-panel p-1 shadow-popover flex flex-wrap items-center gap-1"
        :style="{ left: `${bubble.left}px`, top: `${bubble.top}px` }"
        :label="t(locale, 'editorBubbleToolbar')"
      >
        <IconButton
          v-for="command in markCommands"
          :key="command.id"
          variant="toolbar"
          size="sm"
          :label="command.label"
          :pressed="isMarkActive(command.active![0])"
          @click="command.run(editor)"
        >
          <Icon :icon="command.icon" />
        </IconButton>
        <IconButton
          variant="toolbar"
          size="sm"
          :label="t(locale, 'editorToolLink')"
          :pressed="isMarkActive('link')"
          @click="openLinkDialog"
        >
          <Icon :icon="Link2" />
        </IconButton>
      </Toolbar>

      <div
        v-if="slash && filteredSlashItems.length > 0"
        ref="slashRef"
        class="fixed z-(--z-popover) max-w-[calc(100vw-24px)] bg-paper border border-hairline rounded-panel p-1 shadow-popover grid gap-0.5 min-w-[220px] max-h-[280px] overflow-y-auto"
        :style="{ left: `${slash.left}px`, top: `${slash.top}px` }"
        role="listbox"
        :aria-label="t(locale, 'editorBodyPlaceholder')"
      >
        <Button
          v-for="(item, idx) in filteredSlashItems"
          :key="item.id"
          variant="quiet"
          role="option"
          class="justify-start gap-2 w-full min-h-0 px-2.5 py-1.5 border-0 rounded-control text-start text-ink font-sans font-ui-regular tracking-normal text-control leading-[1.45] hover:not-disabled:no-underline hover:not-disabled:bg-inset aria-selected:bg-inset"
          :aria-selected="idx === slashIndex % filteredSlashItems.length"
          @mousedown.prevent
          @mouseenter="slashIndex = idx"
          @click="executeSlashItem(item)"
        >
          <Icon :icon="item.icon" :size="15" />
          <span>{{ item.label }}</span>
        </Button>
      </div>
    </Teleport>

    <Dialog
      v-model:open="linkOpen"
      :title="t(locale, 'editorToolLink')"
      initial-focus-selector="#editor-link-url"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="void handleSaveLink()">
        <Field :label="t(locale, 'editorToolLink')" html-for="editor-link-url" :error="linkError">
          <Input
            id="editor-link-url"
            v-model="linkUrl"
            size="compact"
            type="url"
            placeholder="https://example.com"
            @input="linkError = null"
          />
        </Field>
        <div class="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary">{{ t(locale, "save") }}</Button>
          <Button v-if="isMarkActive('link')" tone="error" @click="void handleRemoveLink()">
            {{ t(locale, "remove") }}
          </Button>
          <Button @click="linkOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>
  </div>
</template>
