<script setup lang="ts">
import { CornerDownRight } from "@lucide/vue";
import { Button, Icon, Stamp } from "@penria/ui";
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
      <span v-if="props.comment.isAuthor" class="text-micro tracking-[0.08em] text-metadata">
        {{ props.messages.letterAuthorBadge }}
      </span>
      <span
        v-if="props.comment.replyToAuthorName"
        class="inline-flex min-w-0 items-center gap-1 type-meta [overflow-wrap:anywhere]"
      >
        <Icon :icon="CornerDownRight" :size="13" />
        {{ props.comment.replyToAuthorName }}
      </span>
      <time class="type-meta" :datetime="props.comment.createdAt">
        {{ formatIsoDate(props.comment.createdAt) }}
      </time>
      <Stamp v-if="props.comment.status === 'pending'" tone="info">
        {{ props.messages.letterPendingSelf }}
      </Stamp>
    </div>

    <div
      class="comment-prose mt-1 [overflow-wrap:anywhere] [&>*+*]:mt-2"
      v-html="props.comment.contentHtml"
    />

    <div v-if="props.allowReply && props.comment.status === 'approved'" class="mt-1.5">
      <Button variant="quiet" :disabled="props.disabled" @click="emit('reply', props.comment)">
        {{ props.messages.letterReply }}
      </Button>
    </div>
  </article>
</template>
