<script setup lang="ts">
import { ChevronDown, Link2, Plus } from "@lucide/vue";
import { ActionMenu, Button, Icon, IconButton, Input, Toolbar } from "@penria/ui";
import type { Editor } from "@tiptap/core";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import type { EditorMediaKind } from "~/lib/editor/context";
import {
  createInsertCommands,
  createMarkCommands,
  createTextBlockCommands,
  type EditorCommand,
  flattenCommands,
} from "./editor-commands";
import { EDITOR_UI } from "./editor-helpers";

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
  openLink: [];
  pickMedia: [kind: EditorMediaKind, position: number];
}>();

const locked = computed(() => !props.editor || props.disabled);

const pickMedia = (kind: EditorMediaKind, position: number) => emit("pickMedia", kind, position);
const markCommands = computed(() => createMarkCommands(props.locale));
const blockCommands = computed(() => createTextBlockCommands(props.locale, pickMedia));
const insertCommands = computed(() => createInsertCommands(props.locale, pickMedia));
const mobileInsertItems = computed(() => toMenuItems(flattenCommands(insertCommands.value)));

function toMenuItems(commands: readonly EditorCommand[]) {
  return commands.map((command) => ({
    id: command.id,
    label: command.label,
    icon: command.icon,
    onSelect: () => run(command),
  }));
}

function run(command: EditorCommand) {
  if (props.editor) command.run(props.editor);
}

function isPressed(active: EditorCommand["active"]): boolean | undefined {
  // Access selectionTick so Vue re-evaluates active states on editor selection changes.
  void props.selectionTick;
  return active && Boolean(props.editor?.isActive(...active));
}

const codeFilename = computed(() => {
  void props.selectionTick;
  return String(props.editor?.getAttributes("codeBlock").filename ?? "");
});

function updateCodeFilename(raw: string) {
  const filename = raw.trim() ? raw : null;
  props.editor?.chain().updateAttributes("codeBlock", { filename }).run();
}

const tableActions = computed<
  { label: string; tone?: "error"; run: (editor: Editor) => boolean }[]
>(() => [
  {
    label: t(props.locale, "editorTableAddRow"),
    run: (editor) => editor.chain().focus().addRowAfter().run(),
  },
  {
    label: t(props.locale, "editorTableDeleteRow"),
    run: (editor) => editor.chain().focus().deleteRow().run(),
  },
  {
    label: t(props.locale, "editorTableAddColumn"),
    run: (editor) => editor.chain().focus().addColumnAfter().run(),
  },
  {
    label: t(props.locale, "editorTableDeleteColumn"),
    run: (editor) => editor.chain().focus().deleteColumn().run(),
  },
  {
    label: t(props.locale, "editorTableDelete"),
    tone: "error",
    run: (editor) => editor.chain().focus().deleteTable().run(),
  },
]);

/** Options for the block at the caret: a bar at the bottom on phones, a second row on desktop. */
const CONTEXT_ROW =
  "fixed inset-x-0 bottom-0 z-(--z-sticky) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-0 border-t border-hairline m-0 px-3 py-2 pb-[calc(8px+env(safe-area-inset-bottom))] shadow-popover min-w-0 flex flex-wrap items-center gap-2 md:static md:inset-auto md:z-auto md:bg-transparent md:backdrop-blur-none md:px-0 md:py-0 md:pt-2 md:mt-2 md:shadow-none";
</script>

<template>
  <div
    class="bg-paper md:supports-[backdrop-filter]:bg-paper/96 md:supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline mb-6 md:mb-8 md:sticky md:top-(--header-height) md:z-(--z-sticky)"
  >
    <div :class="[EDITOR_UI.desk, 'pb-2 md:py-2']">
      <Toolbar
        class="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar scroll-px-2 py-0.5 pr-4 md:flex-wrap md:overflow-visible md:py-0 md:pr-0"
        :label="t(locale, 'editorPageTitle')"
      >
        <IconButton
          v-for="command in markCommands"
          :key="command.id"
          variant="toolbar"
          :label="command.label"
          :pressed="isPressed(command.active)"
          :disabled="locked"
          @click="run(command)"
        >
          <Icon :icon="command.icon" />
        </IconButton>

        <IconButton
          variant="toolbar"
          :label="t(locale, 'editorToolLink')"
          :pressed="isPressed(['link'])"
          :disabled="locked"
          @click="emit('openLink')"
        >
          <Icon :icon="Link2" />
        </IconButton>

        <IconButton
          v-for="command in blockCommands"
          :key="command.id"
          variant="toolbar"
          :label="command.label"
          :pressed="isPressed(command.active)"
          :disabled="locked"
          @click="run(command)"
        >
          <Icon :icon="command.icon" />
        </IconButton>

        <!-- Phones collect the block commands in one menu. -->
        <ActionMenu
          class="flex-none md:hidden"
          trigger-variant="toolbar"
          trigger-class="border-hairline px-2.5"
          :label="t(locale, 'editorInsertBlock')"
          :items="mobileInsertItems"
          :disabled="locked"
          :restore-focus-on-select="false"
          align="start"
          loop
          @mousedown.prevent
        >
          <template #trigger>
            <Icon :icon="Plus" />
            <span class="text-meta whitespace-nowrap">{{ t(locale, "editorInsertBlock") }}</span>
          </template>
        </ActionMenu>

        <template v-for="command in insertCommands" :key="command.id">
          <ActionMenu
            v-if="'items' in command"
            class="hidden flex-none md:inline-flex"
            trigger-variant="toolbar"
            :trigger-pressed="isPressed(command.active)"
            :label="command.label"
            :items="toMenuItems(command.items)"
            :disabled="locked"
            :restore-focus-on-select="false"
            align="start"
            loop
            @mousedown.prevent
          >
            <template #trigger>
              <Icon :icon="command.icon" />
              <Icon :icon="ChevronDown" class="size-3!" />
            </template>
          </ActionMenu>
          <IconButton
            v-else
            variant="toolbar"
            class="hidden md:inline-flex"
            :label="command.label"
            :pressed="isPressed(command.active)"
            :disabled="locked"
            @click="run(command)"
          >
            <Icon :icon="command.icon" />
          </IconButton>
        </template>
      </Toolbar>

      <fieldset
        v-if="isPressed(['codeBlock'])"
        :class="CONTEXT_ROW"
        :aria-label="t(locale, 'editorToolCodeBlock')"
      >
        <label class="type-meta" for="editor-code-filename">
          {{ t(locale, "editorCodeFilename") }}
        </label>
        <Input
          id="editor-code-filename"
          size="compact"
          monospace
          class="w-[min(260px,100%)] text-meta"
          :placeholder="t(locale, 'editorCodeFilenamePlaceholder')"
          :model-value="codeFilename"
          :disabled="disabled"
          @update:model-value="updateCodeFilename"
        />
      </fieldset>

      <fieldset
        v-if="editor && isPressed(['table'])"
        :class="CONTEXT_ROW"
        :aria-label="t(locale, 'editorToolTable')"
      >
        <Button
          v-for="action in tableActions"
          :key="action.label"
          :tone="action.tone"
          :disabled="disabled"
          @mousedown.prevent
          @click="action.run(editor)"
        >
          {{ action.label }}
        </Button>
      </fieldset>
    </div>
  </div>
</template>
