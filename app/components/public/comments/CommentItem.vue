<script setup lang="ts">
import { CornerDownRight, Info } from "lucide-vue-next";
import type { PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";
import { formatIsoDate } from "#shared/i18n/format";
import { isSafeHttpUrl } from "./helpers";

const props = defineProps<{
  comment: PublicCommentItem;
  messages: EngagementMessages;
  allowReply: boolean;
  disabled: boolean;
}>();

const emit = defineEmits<{
  reply: [comment: PublicCommentItem];
}>();
</script>

<template>
  <article
    :id="`letter-${props.comment.id}`"
    class="min-w-0 [scroll-margin-top:calc(var(--header-height)+16px)]"
  >
    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
      <span class="min-w-0 font-ui-semibold [overflow-wrap:anywhere]">
        <a
          v-if="isSafeHttpUrl(props.comment.authorUrl)"
          :href="props.comment.authorUrl"
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          class="min-w-0 [overflow-wrap:anywhere]"
        >
          {{ props.comment.authorName }}
        </a>
        <template v-else>{{ props.comment.authorName }}</template>
      </span>
      <span v-if="props.comment.isAuthor" class="text-[11px] tracking-[0.08em] text-metadata">
        {{ props.messages.letterAuthorBadge }}
      </span>
      <span
        v-if="props.comment.replyToAuthorName"
        class="inline-flex min-w-0 items-center gap-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [overflow-wrap:anywhere]"
      >
        <CornerDownRight
          :size="13"
          :stroke-width="1.65"
          class="size-[13px] shrink-0"
          aria-hidden="true"
        />
        {{ props.comment.replyToAuthorName }}
      </span>
      <time
        class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
        :datetime="props.comment.createdAt"
      >
        {{ formatIsoDate(props.comment.createdAt) }}
      </time>
      <span
        v-if="props.comment.status === 'pending'"
        class="inline-flex w-fit max-w-full items-center gap-[5px] border border-feedback-line bg-feedback-bg px-1.5 py-[1px] font-sans font-ui-semibold text-[12px] leading-[1.55] text-feedback-text [overflow-wrap:anywhere]"
        data-tone="info"
      >
        <Info :size="14" :stroke-width="1.65" class="size-3.5 shrink-0" aria-hidden="true" />
        {{ props.messages.letterPendingSelf }}
      </span>
    </div>

    <div
      class="comment-prose mt-1 [overflow-wrap:anywhere] [&>*+*]:mt-2"
      v-html="props.comment.contentHtml"
    />

    <div v-if="props.allowReply && props.comment.status === 'approved'" class="mt-1.5">
      <button
        type="button"
        class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px] [@media(pointer:coarse)]:min-h-11"
        :disabled="props.disabled"
        @click="emit('reply', props.comment)"
      >
        {{ props.messages.letterReply }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.comment-prose :deep(a) {
  text-decoration: underline;
  text-decoration-color: var(--hairline);
  text-underline-offset: 3px;
  transition: text-decoration-color var(--ink-fast) var(--ink-ease);
}

@media (hover: hover) {
  .comment-prose :deep(a:hover) {
    text-decoration-color: var(--ink);
  }
}

.comment-prose :deep(ul) {
  list-style: disc;
  padding-inline-start: 1.35em;
}

.comment-prose :deep(ol) {
  list-style: decimal;
  padding-inline-start: 1.35em;
}

.comment-prose :deep(li + li) {
  margin-block-start: 0.25rem;
}

.comment-prose :deep(blockquote) {
  border-inline-start: 2px solid var(--hairline);
  padding-inline-start: 0.75rem;
  color: var(--secondary);
}

.comment-prose :deep(blockquote > * + *) {
  margin-block-start: 0.5rem;
}

.comment-prose :deep(:not(pre) > code) {
  background: var(--inset);
  padding: 0.1em 0.35em;
  border-radius: 2px;
  font-size: 0.86em;
}

.comment-prose :deep(pre) {
  max-inline-size: 100%;
  overflow-x: auto;
  background: var(--inset);
  border: 1px solid var(--hairline);
  border-radius: 2px;
  padding: 0.625rem 0.75rem;
  font-size: 0.85em;
  line-height: 1.55;
  white-space: pre;
}

.comment-prose :deep(pre code) {
  background: transparent;
  padding: 0;
  font: inherit;
}

.comment-prose :deep(img) {
  height: auto;
  max-width: 100%;
}
</style>
