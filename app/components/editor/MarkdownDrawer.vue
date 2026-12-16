<script setup lang="ts">
import { Copy, Download, FileUp, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { docToMarkdown, markdownToPenriaDoc } from "#shared/editor/markdown";
import { countDocWords, normalizePenriaDoc } from "#shared/editor/tiptap";
import { type Locale, t } from "#shared/i18n";
import type { TiptapDoc } from "#shared/schema";
import EditorDialog from "./EditorDialog.vue";
import { copyToClipboard, EDITOR_UI } from "./editor-helpers";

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
  <EditorDialog
    :open="open"
    :title="isZh ? 'Markdown 导入 / 导出' : 'Markdown Import / Export'"
    :locale="locale"
    variant="drawer"
    @close="emit('close')"
  >
    <div class="grid gap-4 content-start">
      <fieldset
        class="border-0 m-0 p-0 min-w-0 flex flex-wrap gap-1"
        :aria-label="isZh ? '操作模式' : 'Mode'"
      >
        <button
          type="button"
          :class="EDITOR_UI.filter"
          :aria-pressed="mode === 'export'"
          @click="mode = 'export'"
        >
          <Download :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          {{ isZh ? "导出 Markdown" : "Export" }}
        </button>
        <button
          type="button"
          :class="EDITOR_UI.filter"
          :aria-pressed="mode === 'import'"
          @click="mode = 'import'"
        >
          <Upload :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
          {{ isZh ? "导入 Markdown" : "Import" }}
        </button>
      </fieldset>

      <template v-if="mode === 'export'">
        <div :class="EDITOR_UI.field">
          <span :class="EDITOR_UI.fieldLabel">{{ isZh ? "导出方言" : "Dialect" }}</span>
          <fieldset
            class="border-0 m-0 p-0 min-w-0 flex flex-wrap gap-1"
            :aria-label="isZh ? '导出方言' : 'Dialect'"
          >
            <button
              type="button"
              :class="EDITOR_UI.filter"
              :aria-pressed="dialect === 'penria'"
              @click="dialect = 'penria'"
            >
              Penria
            </button>
            <button
              type="button"
              :class="EDITOR_UI.filter"
              :aria-pressed="dialect === 'portable'"
              @click="dialect = 'portable'"
            >
              {{ isZh ? "标准 Markdown" : "Standard" }}
            </button>
          </fieldset>
          <p :class="EDITOR_UI.meta">
            {{
              dialect === "penria"
                ? isZh
                  ? "保留音频、视频、折叠块、标签页与多栏指令语法。"
                  : "Preserves Penria directives (::audio, ::video, :::details, ::::tabs, ::::columns)."
                : isZh
                  ? "输出最大兼容性的通用 Markdown 语法。"
                  : "Outputs standard portable Markdown syntax."
            }}
          </p>
        </div>

        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="md-export-output">Markdown</label>
          <textarea
            id="md-export-output"
            :class="[EDITOR_UI.textarea, 'font-mono text-[13px] leading-[1.55] [tab-size:2]']"
            rows="14"
            readonly
            :value="exportedMarkdown"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" :class="EDITOR_UI.buttonPrimary" @click="void handleCopy()">
            <Copy :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ copied ? t(locale, "copied") : t(locale, "copy") }}
          </button>
          <button type="button" :class="EDITOR_UI.button" @click="handleDownload">
            <Download :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ isZh ? "下载 .md" : "Download .md" }}
          </button>
        </div>
      </template>

      <template v-else>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            :class="EDITOR_UI.button"
            :disabled="disabled"
            @click="fileInputRef?.click()"
          >
            <FileUp :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
            {{ isZh ? "选择 .md 文件" : "Choose .md file" }}
          </button>
          <input
            ref="fileInputRef"
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            hidden
            @change="void handleReadFile($event)"
          >
        </div>

        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="md-import-input">
            {{
              isZh
                ? "粘贴 Markdown 内容（支持 Penria 指令）"
                : "Paste Markdown (supports Penria directives)"
            }}
          </label>
          <textarea
            id="md-import-input"
            v-model="importText"
            :class="[EDITOR_UI.textarea, 'font-mono text-[13px] leading-[1.55] [tab-size:2]']"
            rows="14"
            :disabled="disabled"
            :placeholder="isZh ? '# 标题\n\n正文内容…' : '# Heading\n\nWrite or paste Markdown…'"
          />
        </div>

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
          <button
            type="button"
            :class="EDITOR_UI.buttonPrimary"
            :disabled="disabled || !parsedImportPreview"
            @click="handleApplyImport"
          >
            {{ isZh ? "导入到编辑器" : "Apply to editor" }}
          </button>
          <button type="button" :class="EDITOR_UI.button" @click="emit('close')">
            {{ t(locale, "cancel") }}
          </button>
        </div>
      </template>
    </div>
  </EditorDialog>
</template>
