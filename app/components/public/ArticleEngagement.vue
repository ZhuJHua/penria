<script setup lang="ts">
import { Heart } from "lucide-vue-next";
import type { EngagementMessages } from "#shared/i18n";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/lib/reader-types";
import ArticleComments from "~/components/public/ArticleComments.vue";

const props = defineProps<{
  messages: EngagementMessages;
  targetId: string;
  targetKind: "post" | "page";
  allowComments: boolean;
  initialComments: readonly PublicCommentItem[];
  policy: CommentPolicySummary;
  initialLikes: number;
  initialCount: number;
}>();

const emit = defineEmits<{
  "update:likeCount": [count: number];
  "update:commentCount": [count: number];
}>();

const visitor = useVisitorBootstrap(() => props.targetId, props.targetKind);
const likes = ref(props.initialLikes);
const count = ref(props.initialCount);
const busy = ref(false);
const failed = ref(false);

watch(
  () => [props.targetId, props.initialLikes, props.initialCount] as const,
  ([_id, nextLikes, nextCount]) => {
    likes.value = nextLikes;
    count.value = nextCount;
    failed.value = false;
  },
);

async function toggleLike() {
  busy.value = true;
  failed.value = false;
  try {
    const res = await fetch(`/api/posts/${encodeURIComponent(props.targetId)}/like`, {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ liked: !visitor.liked.value }),
    });
    if (!res.ok) throw new Error();
    const result = (await res.json()) as { liked: boolean; likeCount: number };
    visitor.setLikedState(result.liked);
    likes.value = result.likeCount;
    emit("update:likeCount", result.likeCount);
  } catch {
    failed.value = true;
  } finally {
    busy.value = false;
  }
}

function handleApprovedComment() {
  count.value += 1;
  emit("update:commentCount", count.value);
}
</script>

<template>
  <div v-if="targetKind === 'post' || visitor.failed.value" class="reader-actions">
    <button
      v-if="targetKind === 'post'"
      type="button"
      class="button"
      :aria-pressed="visitor.liked.value"
      :disabled="!visitor.ready.value || busy"
      @click="toggleLike"
    >
      <Heart :size="15" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
      {{ visitor.liked.value ? messages.liked : messages.like }}
      <span class="meta">{{ likes }}</span>
    </button>
    <span v-if="failed" role="alert" class="meta" data-tone="error">
      {{ messages.errorGeneric }}
    </span>
    <div v-if="visitor.failed.value" role="status" class="od-cluster">
      <span class="meta">{{ messages.visitorStatusLoadFailed }}</span>
      <button type="button" class="quiet" @click="visitor.refresh()">
        {{ messages.visitorReloadStatus }}
      </button>
    </div>
  </div>
  <ArticleComments
    :messages="messages"
    :target-id="targetId"
    :target-kind="targetKind"
    :allow-comments="allowComments"
    :initial-comments="initialComments"
    :policy="policy"
    :visitor="visitor"
    @approved-comment="handleApprovedComment"
  />
</template>
