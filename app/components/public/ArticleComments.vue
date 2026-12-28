<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";
import type { VisitorBootstrapState } from "~/composables/useVisitorBootstrap";
import { animateEntrance } from "~/utils/motion";
import CommentForm from "./comments/CommentForm.vue";
import CommentThread from "./comments/CommentThread.vue";
import { buildThreads, type ReplyTarget } from "./comments/helpers";

const props = defineProps<{
  messages: EngagementMessages;
  targetId: string;
  targetKind: "post" | "page";
  allowComments: boolean;
  initialComments: readonly PublicCommentItem[];
  policy: CommentPolicySummary;
  visitor: VisitorBootstrapState;
}>();

const emit = defineEmits<{
  approvedComment: [];
}>();

const localApproved = ref<PublicCommentItem[]>([]);
const replyTarget = ref<ReplyTarget | null>(null);
const submitting = ref(false);
const commentFormRef = ref<InstanceType<typeof CommentForm> | null>(null);

watch(
  () => props.targetId,
  () => {
    localApproved.value = [];
    replyTarget.value = null;
  },
);

const threads = computed(() => {
  const byId = new Map<string, PublicCommentItem>();
  for (const item of props.initialComments) byId.set(item.id, item);
  for (const item of localApproved.value) byId.set(item.id, item);
  return buildThreads([...byId.values()], props.visitor.myPending.value);
});

function handleSelectReply(comment: PublicCommentItem, rootId: string) {
  replyTarget.value = {
    rootId,
    replyToId: comment.id,
    authorName: comment.authorName,
  };
  commentFormRef.value?.focusForReply();
}

async function handleSubmitted({
  comment,
  pending,
}: {
  comment: PublicCommentItem;
  pending: boolean;
}) {
  if (pending) {
    props.visitor.appendPendingComment(comment);
  } else {
    if (!localApproved.value.some((c) => c.id === comment.id)) {
      localApproved.value = [...localApproved.value, comment];
    }
    emit("approvedComment");
  }
  replyTarget.value = null;
  await nextTick();
  const letter = document.getElementById(`letter-${comment.id}`);
  if (letter) animateEntrance([letter], { duration: 340 });
}
</script>

<template>
  <section
    id="letters"
    class="mt-9 font-sans text-[15px] leading-[1.65] [scroll-margin-top:calc(var(--header-height)+16px)] md:mt-12 md:text-[16px]"
    aria-labelledby="letters-heading"
  >
    <h2
      id="letters-heading"
      class="mb-5 font-serif font-reading-semibold text-[26px] leading-[1.4] [overflow-wrap:anywhere]"
    >
      {{ props.messages.lettersTitle }}
    </h2>

    <div v-if="threads.length > 0" class="grid gap-5 sm:gap-6">
      <CommentThread
        v-for="thread in threads"
        :key="thread.root.id"
        :thread="thread"
        :messages="props.messages"
        :allow-comments="props.allowComments"
        :submitting="submitting"
        @reply="handleSelectReply"
      />
    </div>
    <p v-else class="py-5 text-metadata">{{ props.messages.lettersEmpty }}</p>

    <p
      v-if="!props.allowComments"
      class="mt-5 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
    >
      {{ props.messages.lettersClosed }}
    </p>
    <CommentForm
      v-else
      ref="commentFormRef"
      v-model:submitting="submitting"
      :messages="props.messages"
      :target-id="props.targetId"
      :target-kind="props.targetKind"
      :allow-comments="props.allowComments"
      :policy="props.policy"
      :visitor="props.visitor"
      :reply-target="replyTarget"
      @cancel-reply="replyTarget = null"
      @submitted="handleSubmitted"
    />
  </section>
</template>
