<script setup lang="ts">
import { Heart } from "@lucide/vue";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";
import ArticleComments from "~/components/public/ArticleComments.vue";
import Button from "~/components/ui/Button.vue";
import { animateLikePop, animateRollEnter, animateRollLeave } from "~/utils/motion";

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
const heartRef = ref<HTMLElement | null>(null);

watch(
  () => [props.targetId, props.initialLikes, props.initialCount] as const,
  ([_id, nextLikes, nextCount]) => {
    likes.value = nextLikes;
    count.value = nextCount;
    failed.value = false;
  },
);

function onRollEnter(el: Element, done: () => void) {
  animateRollEnter(el, visitor.liked.value ? 1 : -1, done);
}

function onRollLeave(el: Element, done: () => void) {
  animateRollLeave(el, visitor.liked.value ? 1 : -1, done);
}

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
    if (result.liked && heartRef.value) animateLikePop(heartRef.value);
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
  <div
    v-if="targetKind === 'post' || visitor.failed.value"
    class="mt-8 mb-5 flex flex-wrap items-center gap-3"
  >
    <Button
      v-if="targetKind === 'post'"
      class="aria-[pressed=true]:border-secondary aria-[pressed=true]:bg-inset [@media(pointer:coarse)]:min-h-11"
      :aria-pressed="visitor.liked.value"
      :disabled="!visitor.ready.value || busy"
      @click="toggleLike"
    >
      <span ref="heartRef" class="inline-flex shrink-0" aria-hidden="true">
        <Heart
          :size="15"
          :class="[
            'size-[15px] transition-[fill] duration-240 ease-ink',
            visitor.liked.value ? 'fill-current' : 'fill-transparent',
          ]"
        />
      </span>
      {{ visitor.liked.value ? messages.liked : messages.like }}
      <span
        class="ink-roll font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
        aria-hidden="true"
      >
        <Transition :css="false" @enter="onRollEnter" @leave="onRollLeave">
          <span :key="likes">{{ likes }}</span>
        </Transition>
      </span>
      <span class="sr-only">{{ likes }}</span>
    </Button>
    <span
      v-if="failed"
      role="alert"
      class="inline-flex items-center gap-1.5 font-sans font-ui-regular text-[13px] leading-[1.65] text-feedback-text tabular-nums"
      data-tone="error"
    >
      {{ messages.errorGeneric }}
    </span>
    <div v-if="visitor.failed.value" role="status" class="flex flex-wrap items-center gap-2">
      <span class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ messages.visitorStatusLoadFailed }}
      </span>
      <Button
        variant="quiet"
        class="min-h-10 md:min-h-[34px] [@media(pointer:coarse)]:min-h-11"
        @click="visitor.refresh()"
      >
        {{ messages.visitorReloadStatus }}
      </Button>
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
