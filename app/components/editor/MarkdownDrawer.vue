<script setup lang="ts">
import { Copy, Download, FileUp } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { docToMarkdown, markdownToPenriaDoc } from "#shared/editor/markdown";
import { countDocWords, normalizePenriaDoc } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import type { TiptapDoc } from "#shared/schema";
import { Button, Dialog, Field, SegmentedControl, type SegmentedOption } from "~/components/ui";
import { copyToClipboard } from "~/utils/format";
import { EDITOR_UI } from "./editor-helpers";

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
const fileInputRef = ref<HTMLInputElement | null>(null);

const isZh = computed(() => props.locale === "zh-CN");

const modeOptions = computed<SegmentedOption<"export" | "import">[]>(() => [
  { value: "export", label: isZh.value ? "导出 Markdown" : "Export" },
  { value: "import", label: isZh.value ? "导入 Markdown" : "Import" },
]);

const dialectOptions = computed<SegmentedOption<"penria" | "portable">[]>(() => [
  { value: "penria", label: "Penria" },
  { value: "portable", label: isZh.value ? "标准 Markdown" : "Standard" },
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

async function handleReadFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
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
  <Dialog
    :open="open"
    :title="isZh ? 'Markdown 导入 / 导出' : 'Markdown Import / Export'"
    variant="drawer"
    @close="emit('close')"
  >
    <div class="grid gap-4 content-start">
      <SegmentedControl
        v-model="mode"
        group-id="markdown-drawer-mode"
        :label="isZh ? '操作模式' : 'Mode'"
        :options="modeOptions"
      />

      <template v-if="mode === 'export'">
        <Field :label="isZh ? '导出方言' : 'Dialect'">
          <SegmentedControl
            v-model="dialect"
            group-id="markdown-drawer-dialect"
            :label="isZh ? '导出方言' : 'Dialect'"
            :options="dialectOptions"
          />
          <template #hint>
            {{
              dialect === "penria"
                ? isZh
                  ? "保留音频、视频、折叠块、标签页与多栏指令语法。"
                  : "Preserves Penria directives (::audio, ::video, :::details, ::::tabs, ::::columns)."
                : isZh
                  ? "输出最大兼容性的通用 Markdown 语法。"
                  : "Outputs standard portable Markdown syntax."
            }}
          </template>
        </Field>

        <Field label="Markdown" html-for="md-export-output">
          <textarea
            id="md-export-output"
            class="font-mono text-[13px] leading-[1.55] [tab-size:2]"
            rows="14"
            readonly
            :value="exportedMarkdown"
          />
        </Field>

        <div class="flex flex-wrap items-center gap-2">
          <Button variant="primary" @click="void handleCopy()">
            <Copy :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ copied ? t(locale, "copied") : t(locale, "copy") }}
          </Button>
          <Button @click="handleDownload">
            <Download :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ isZh ? "下载 .md" : "Download .md" }}
          </Button>
        </div>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <Button :disabled="disabled" @click="fileInputRef?.click()">
            <FileUp :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ isZh ? "选择 .md 文件" : "Choose .md file" }}
          </Button>
          <input
            id="markdown-drawer-file"
            ref="fileInputRef"
            name="markdownFile"
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            hidden
            @change="void handleReadFile($event)"
          >
        </div>

        <Field
          :label="
            isZh
              ? '粘贴 Markdown 内容（支持 Penria 指令）'
              : 'Paste Markdown (supports Penria directives)'
          "
          html-for="md-import-input"
        >
          <textarea
            id="md-import-input"
            v-model="importText"
            class="font-mono text-[13px] leading-[1.55] [tab-size:2]"
            rows="14"
            :disabled="disabled"
            :placeholder="isZh ? '# 标题\n\n正文内容…' : '# Heading\n\nWrite or paste Markdown…'"
          />
        </Field>

        <p v-if="parsedImportPreview" :class="EDITOR_UI.meta">
          {{
            isZh
              ? `已解析 ${parsedImportPreview.blocks} 个内容块 · ${parsedImportPreview.words} 字`
              : `Parsed ${parsedImportPreview.blocks} blocks · ${parsedImportPreview.words} words`
          }}
        </p>

        <p :class="EDITOR_UI.meta">
          {{
            isZh
              ? "应用导入将替换当前正文内容。"
              : "Applying import replaces the current body content."
          }}
        </p>

        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            :disabled="disabled || !parsedImportPreview"
            @click="handleApplyImport"
          >
            {{ isZh ? "导入到编辑器" : "Apply to editor" }}
          </Button>
          <Button @click="emit('close')">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </template>
    </div>
  </Dialog>
</template>
