<script setup lang="ts">
import { shift } from "@floating-ui/dom";
import { Link2 } from "@lucide/vue";
import { Button, Dialog, Field, Icon, Input, overlayPanelVariants, Toolbar } from "@penria/ui";
import type { Editor, EditorEvents } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion";
import { BubbleMenu } from "@tiptap/vue-3/menus";
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import type { EditorMediaKind } from "~/lib/editor/context";
import { isSafeLinkUrl } from "~/utils/validation";
import EditorToolbarButton from "./EditorToolbarButton.vue";
import {
  createInsertCommands,
  createMarkCommands,
  createTextBlockCommands,
  type EditorCommand,
  flattenCommands,
} from "./editor-commands";

export interface EditorMenusHandle {
  openLinkDialog: () => void;
}

const props = defineProps<{
  editor: Editor | null;
  locale: Locale;
}>();

const emit = defineEmits<{
  pickMedia: [kind: EditorMediaKind, position: number];
}>();

const BUBBLE_KEY = new PluginKey("penriaBubbleMenu");
const SLASH_KEY = new PluginKey("penriaSlashMenu");
const PANEL = overlayPanelVariants({ class: "max-w-[calc(100vw-24px)] p-1" });

const bubbleRef = ref<InstanceType<typeof BubbleMenu> | null>(null);
/** BubbleMenu keeps its slot mounted while hidden, where it would render on every transaction. */
const bubbleOpen = ref(false);
const bubbleOptions = {
  shift: { padding: 12 },
  onShow: () => {
    bubbleOpen.value = true;
  },
  onHide: () => {
    bubbleOpen.value = false;
  },
};
const slash = shallowRef<SuggestionProps<EditorCommand, EditorCommand> | null>(null);
const slashIndex = ref(0);
const slashRef = ref<HTMLDivElement | null>(null);
const linkOpen = ref(false);
const linkUrl = ref("");
const linkError = ref<string | null>(null);

const markCommands = computed(() => createMarkCommands(props.locale));
const slashCommands = computed(() => {
  const pickMedia = (kind: EditorMediaKind, position: number) => emit("pickMedia", kind, position);
  return [
    ...createTextBlockCommands(props.locale, pickMedia),
    ...flattenCommands(createInsertCommands(props.locale, pickMedia)),
  ];
});

function isMarkActive(name: string): boolean {
  return Boolean(props.editor?.isActive(name));
}

const shouldShowBubble: InstanceType<typeof BubbleMenu>["shouldShow"] = ({
  editor,
  element,
  view,
  state,
  from,
  to,
}) =>
  editor.isEditable &&
  (view.hasFocus() || element.contains(document.activeElement)) &&
  state.doc.textBetween(from, to).length > 0 &&
  !editor.isActive("codeBlock");

function createSlashPlugin(editor: Editor) {
  return Suggestion<EditorCommand, EditorCommand>({
    editor,
    pluginKey: SLASH_KEY,
    char: "/",
    allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name === "paragraph",
    items: ({ query }) => {
      const q = query.toLowerCase();
      return slashCommands.value.filter(
        ({ label, keywords }) => label.toLowerCase().includes(q) || keywords?.includes(q),
      );
    },
    command: ({ editor: ed, range, props: command }) => {
      ed.chain().focus().deleteRange(range).run();
      command.run(ed);
    },
    offset: { mainAxis: 6 },
    floatingUi: { middleware: [shift({ padding: 12 })] },
    render: () => ({
      onUpdate: (next) => {
        // Every update is announced once more, without items, before they are looked up.
        if (next.loading) return;
        if (next.query !== slash.value?.query) slashIndex.value = 0;
        slash.value = next;
      },
      onExit: () => {
        slash.value = null;
      },
      onKeyDown: ({ event }) => handleSlashKeyDown(event),
    }),
  });
}

function handleSlashKeyDown(event: KeyboardEvent): boolean {
  const items = slash.value?.items ?? [];
  // Safari ends a composition before the Enter that confirmed it, and marks that key 229.
  if (items.length === 0 || event.keyCode === 229) return false;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const step = event.key === "ArrowDown" ? 1 : -1;
    slashIndex.value = (slashIndex.value + step + items.length) % items.length;
    void nextTick(() =>
      slashRef.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }),
    );
    return true;
  }
  const chosen = items[slashIndex.value];
  if (event.key !== "Enter" || !chosen) return false;
  slash.value?.command(chosen);
  return true;
}

/** BubbleMenu ignores the first blur after a button press, even if the press kept the focus. */
function closeMenusOnBlur({ editor, event }: EditorEvents["blur"]) {
  if (!bubbleOpen.value && !slash.value) return;
  if (bubbleRef.value?.$el.contains(event.relatedTarget)) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(BUBBLE_KEY, "hide").setMeta(SLASH_KEY, { exit: true }),
  );
}

watch(
  () => props.editor,
  (editor, _, onCleanup) => {
    if (!editor) return;
    // First, so that Enter and the arrow keys reach the menu before the editor's own keymap.
    editor.registerPlugin(createSlashPlugin(editor), (plugin, plugins) => [plugin, ...plugins]);
    editor.on("blur", closeMenusOnBlur);
    onCleanup(() => {
      editor.off("blur", closeMenusOnBlur);
      editor.unregisterPlugin(SLASH_KEY);
    });
  },
  { immediate: true },
);

watch(
  slashRef,
  (element, _, onCleanup) => {
    if (element && slash.value) onCleanup(slash.value.mount(element));
  },
  { flush: "post" },
);

function openLinkDialog() {
  const ed = props.editor;
  if (!ed) return;
  linkUrl.value = String(ed.getAttributes("link").href ?? "");
  linkError.value = null;
  linkOpen.value = true;
}

async function handleSaveLink() {
  const ed = props.editor;
  if (!ed) return;
  const clean = linkUrl.value.trim();
  if (!clean) return handleRemoveLink();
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

defineExpose<EditorMenusHandle>({
  openLinkDialog,
});
</script>

<template>
  <div>
    <BubbleMenu
      v-if="editor"
      ref="bubbleRef"
      :editor="editor"
      :plugin-key="BUBBLE_KEY"
      :should-show="shouldShowBubble"
      :options="bubbleOptions"
      :class="PANEL"
    >
      <Toolbar
        v-if="bubbleOpen"
        class="flex flex-wrap items-center gap-1"
        :label="t(locale, 'editorBubbleToolbar')"
      >
        <EditorToolbarButton
          v-for="command in markCommands"
          :key="command.id"
          size="sm"
          :label="command.label"
          :icon="command.icon"
          :pressed="isMarkActive(command.active![0])"
          @click="command.run(editor)"
        />
        <EditorToolbarButton
          size="sm"
          :label="t(locale, 'editorToolLink')"
          :icon="Link2"
          :pressed="isMarkActive('link')"
          @click="openLinkDialog"
        />
      </Toolbar>
    </BubbleMenu>

    <Teleport v-if="slash && slash.items.length > 0" to="body">
      <div
        ref="slashRef"
        :class="[PANEL, 'grid gap-0.5 min-w-[220px] max-h-[280px] overflow-y-auto']"
        role="listbox"
        :aria-label="t(locale, 'editorBodyPlaceholder')"
      >
        <Button
          v-for="(item, index) in slash.items"
          :key="item.id"
          variant="row"
          role="option"
          class="gap-2 px-2.5 py-1.5 rounded-control aria-selected:bg-inset"
          :aria-selected="index === slashIndex"
          @mousedown.prevent
          @mouseenter="slashIndex = index"
          @click="slash.command(item)"
        >
          <Icon :icon="item.icon" :size="15" />
          <span>{{ item.label }}</span>
        </Button>
      </div>
    </Teleport>

    <Dialog v-model:open="linkOpen" :title="t(locale, 'editorToolLink')">
      <form class="grid gap-4 content-start" novalidate @submit.prevent="void handleSaveLink()">
        <Field :label="t(locale, 'editorToolLink')" :error="linkError">
          <Input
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
