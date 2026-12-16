<script setup lang="ts">
import type { PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";
import CommentItem from "./CommentItem.vue";
import type { CommentThreadData } from "./helpers";

const props = defineProps<{
  thread: CommentThreadData;
  messages: EngagementMessages;
  allowComments: boolean;
  submitting: boolean;
}>();

const emit = defineEmits<{
  reply: [comment: PublicCommentItem, rootId: string];
}>();
</script>

<template>
  <div class="min-w-0">
    <CommentItem
      :comment="props.thread.root"
      :messages="props.messages"
      :allow-reply="props.allowComments"
      :disabled="props.submitting"
      @reply="(comment) => emit('reply', comment, props.thread.root.id)"
    />

    <div
      v-if="props.thread.replies.length > 0"
      class="mt-[18px] grid gap-[18px] border-l border-hairline pl-3 sm:mt-6 sm:gap-6 sm:pl-[15px]"
    >
      <CommentItem
        v-for="reply in props.thread.replies"
        :key="reply.id"
        :comment="reply"
        :messages="props.messages"
        :allow-reply="props.allowComments"
        :disabled="props.submitting"
        @reply="(comment) => emit('reply', comment, props.thread.root.id)"
      />
    </div>
  </div>
</template>
