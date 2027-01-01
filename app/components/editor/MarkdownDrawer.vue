<script setup lang="ts">
import { Copy, Download, FileUp } from "@lucide/vue";
import {
  Button,
  Dialog,
  Field,
  FilePicker,
  SegmentedControl,
  type SegmentedOption,
  Textarea,
} from "@penria/ui";
import { computed, ref, watch } from "vue";
import { docToMarkdown, markdownToPenriaDoc } from "#shared/editor/markdown";
import { countDocWords, normalizePenriaDoc } from "#shared/editor/tiptap";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { TiptapDoc } from "#shared/schema";
import { copyToClipboard } from "~/utils/format";

const props = withDefaults(
  defineProps<{
    open: boolean;
    locale: Locale;
    title: string;
    contentJson: TiptapDoc;
    disabled?: boolean;
  }>(),
  {
    disabled: false,
  },
);

const emit = defineEmits<{
  close: [];
  import: [doc: TiptapDoc];
}>();

const mode = ref<"export" | "import">("export");
const dialect = ref<"penria" | "portable">("penria");
const importText = ref("");
const copied = ref(false);

const modeOptions = computed<SegmentedOption<"export" | "import">[]>(() => [
  { value: "export", label: t(props.locale, "markdownExport") },
  { value: "import", label: t(props.locale, "markdownImport") },
]);

const dialectOptions = computed<SegmentedOption<"penria" | "portable">[]>(() => [
  { value: "penria", label: "Penria" },
  { value: "portable", label: t(props.locale, "markdownDialectPortable") },
]);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      copied.value = false;
    }
  },
);

const exportedMarkdown = computed(() =>
  docToMarkdown(props.contentJson, { dialect: dialect.value }),
);

const parsedImportPreview = computed(() => {
  const raw = importText.value.trim();
  if (!raw) return null;
  const doc = normalizePenriaDoc(markdownToPenriaDoc(raw));
  const stats = countDocWords(doc);
  return {
    doc,
    blocks: doc.content?.length ?? 0,
    words: stats.wordCount,
  };
});

async function handleCopy() {
  const ok = await copyToClipboard(exportedMarkdown.value);
  copied.value = ok;
  if (ok) {
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  }
}

function handleDownload() {
  const safeName =
    props.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "document";
  const blob = new Blob([exportedMarkdown.value], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

async function handleReadFile(file: File | undefined) {
  if (!file) return;
  importText.value = await file.text();
}

function handleApplyImport() {
  const preview = parsedImportPreview.value;
  if (!preview || props.disabled) return;
  emit("import", preview.doc);
  importText.value = "";
  emit("close");
}
</script>

<template>
  <Dialog :open="open" :title="t(locale, 'markdownTitle')" variant="drawer" @close="emit('close')">
    <div class="grid gap-4 content-start">
      <SegmentedControl v-model="mode" :label="t(locale, 'markdownMode')" :options="modeOptions" />

      <template v-if="mode === 'export'">
        <Field group :label="t(locale, 'markdownDialect')">
          <SegmentedControl v-model="dialect" :options="dialectOptions" />
          <template #hint>
            {{
              t(
                locale,
                dialect === "penria" ? "markdownDialectPenriaHint" : "markdownDialectPortableHint",
              )
            }}
          </template>
        </Field>

        <Field label="Markdown" html-for="md-export-output">
          <Textarea
            id="md-export-output"
            monospace
            readonly
            :rows="14"
            class="text-meta leading-[1.55] [tab-size:2]"
            :model-value="exportedMarkdown"
          />
        </Field>

        <div class="flex flex-wrap items-center gap-2">
          <Button variant="primary" @click="void handleCopy()">
            <Copy :size="14" class="shrink-0" aria-hidden="true" />
            {{ copied ? t(locale, "copied") : t(locale, "copy") }}
          </Button>
          <Button @click="handleDownload">
            <Download :size="14" class="shrink-0" aria-hidden="true" />
            {{ t(locale, "markdownDownload") }}
          </Button>
        </div>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <FilePicker
            id="markdown-drawer-file"
            accept=".md,.markdown,text/markdown,text/plain"
            :disabled="disabled"
            @select="void handleReadFile($event[0])"
            :icon="FileUp"
            :label="t(locale, 'markdownChooseFile')"
          />
        </div>

        <Field :label="t(locale, 'markdownPaste')" html-for="md-import-input">
          <Textarea
            id="md-import-input"
            v-model="importText"
            monospace
            :rows="14"
            class="text-meta leading-[1.55] [tab-size:2]"
            :disabled="disabled"
            :placeholder="t(locale, 'markdownPlaceholder')"
          />
        </Field>

        <p v-if="parsedImportPreview" class="type-meta">
          {{
            tf(locale, "markdownParsed", {
              blocks: parsedImportPreview.blocks,
              words: parsedImportPreview.words,
            })
          }}
        </p>

        <p class="type-meta">
          {{ t(locale, "markdownReplaceHint") }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            :disabled="disabled || !parsedImportPreview"
            @click="handleApplyImport"
          >
            {{ t(locale, "markdownApply") }}
          </Button>
          <Button @click="emit('close')">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </template>
    </div>
  </Dialog>
</template>
