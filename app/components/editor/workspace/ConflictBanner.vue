<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { Button, FeedbackNote, Icon, Surface } from "@penria/ui";
import { docToMarkdown } from "#shared/editor/markdown";
import { type Locale, t } from "#shared/i18n/admin";
import type { TiptapDoc } from "#shared/schema";
import { useToastStore } from "~/stores/toast";
import { copyToClipboard } from "~/utils/format";

const props = defineProps<{
  locale: Locale;
  title: string;
  contentJson: TiptapDoc;
  reviewProtection?: boolean;
  actionBusy: boolean;
}>();

const emit = defineEmits<{
  reloadLatest: [];
  resolve: [];
}>();

const { toast } = useToastStore();

async function copyLocalDraft() {
  const heading = props.title.trim();
  const body = docToMarkdown(props.contentJson, { dialect: "penria" });
  const copied = await copyToClipboard((heading ? `# ${heading}\n\n${body}` : body).trim());
  toast(
    t(props.locale, copied ? "editorConflictCopied" : "copyFailed"),
    copied ? "success" : "warning",
  );
}
</script>

<template>
  <Surface class="mb-5">
    <FeedbackNote tone="error" role="alert">
      {{ t(locale, reviewProtection ? "protectionConflict" : "editorConflict") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2">
      <Button :disabled="actionBusy" @click="emit('reloadLatest')">
        {{ t(locale, "editorConflictLoadServer") }}
      </Button>
      <Button :disabled="actionBusy" @click="void copyLocalDraft()">
        <Icon :icon="Copy" :size="14" />
        {{ t(locale, "editorConflictCopyMine") }}
      </Button>
      <Button tone="error" :disabled="actionBusy" @click="emit('resolve')">
        {{ t(locale, reviewProtection ? "confirmProtection" : "editorConflictReplaceServer") }}
      </Button>
    </div>
  </Surface>
</template>
