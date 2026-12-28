<script setup lang="ts">
import { Heart } from "@lucide/vue";
import type { CommentPolicySummary, PublicCommentItem } from "#shared/contracts";
import type { EngagementMessages } from "#shared/i18n";
import ArticleComments from "~/components/public/ArticleComments.vue";
import { emitMotifBurst } from "~/components/public/motif/burst";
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

function celebrateLike() {
  const el = heartRef.value;
  if (!el) return;
  animateLikePop(el);
  const rect = el.getBoundingClientRect();
  emitMotifBurst({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
}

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
    if (result.liked) celebrateLike();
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
    <button
      v-if="targetKind === 'post'"
      type="button"
      class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:enabled:bg-inset active:enabled:scale-[0.985] disabled:border-hairline disabled:bg-inset disabled:text-metadata aria-[pressed=true]:border-secondary aria-[pressed=true]:bg-inset md:min-h-9 [@media(pointer:coarse)]:min-h-11"
      :aria-pressed="visitor.liked.value"
      :disabled="!visitor.ready.value || busy"
      @click="toggleLike"
    >
      <span ref="heartRef" class="relative inline-flex shrink-0" aria-hidden="true">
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
    </button>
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
      <button
        type="button"
        class="inline-flex min-h-10 items-center justify-center gap-1.5 border-0 bg-transparent p-0 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px] [@media(pointer:coarse)]:min-h-11"
        @click="visitor.refresh()"
      >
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
