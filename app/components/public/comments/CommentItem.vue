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
      <span class="font-ui-semibold [overflow-wrap:anywhere]">
        <a
          v-if="isSafeHttpUrl(props.comment.authorUrl)"
          :href="props.comment.authorUrl"
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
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
        class="inline-flex items-center gap-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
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
      class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] [&>p+p]:mt-2 [&_img]:h-auto [&_img]:max-w-full [&_pre]:max-w-full [&_pre]:overflow-x-auto"
      v-html="props.comment.contentHtml"
    />

    <div v-if="props.allowReply && props.comment.status === 'approved'" class="mt-1.5">
      <button
        type="button"
        class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
        :disabled="props.disabled"
        @click="emit('reply', props.comment)"
      >
        {{ props.messages.letterReply }}
      </button>
    </div>
  </article>
</template>
