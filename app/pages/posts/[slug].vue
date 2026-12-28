<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { storeToRefs } from "pinia";
import type { PublicPostResponse } from "#shared/contracts";
import { detectTextLang, engagementMessages, t, tf } from "#shared/i18n";
import ArticleEngagement from "~/components/public/ArticleEngagement.vue";
import Breadcrumbs from "~/components/public/Breadcrumbs.vue";
import MotifFleuron from "~/components/public/motif/MotifFleuron.vue";
import PostMetadata from "~/components/public/PostMetadata.vue";
import ProseReader from "~/components/public/ProseReader.vue";
import PublicColumns from "~/components/public/PublicColumns.vue";
import PagerLabel from "~/components/ui/PagerLabel.vue";
import { useSiteStore } from "~/stores/site";
import { morphingPostSlug } from "~/utils/post-morph";
import { setSsrResponseHeaders } from "~/utils/ssr";
import { recordArticleView } from "~/utils/visitor";

definePageMeta({ layout: "public", viewTransition: true });

const route = useRoute();
const { site, locale, effectiveMotif } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));
const previewMode = computed(() =>
  typeof route.query.preview === "string" && route.query.preview ? route.query.preview : undefined,
);

const { data, error, refresh } = await useAsyncData<PublicPostResponse>(
  () => `public-post-${slug.value}`,
  () =>
    requestFetch<PublicPostResponse>(`/api/public/posts/${encodeURIComponent(slug.value)}`, {
      query: previewMode.value ? { preview: previewMode.value } : undefined,
    }),
  {
    watch: [slug, previewMode],
    getCachedData: (key, app, ctx) =>
      previewMode.value || (ctx.cause !== "initial" && ctx.cause !== "watch")
        ? undefined
        : (app.payload.data[key] ?? app.static.data[key]),
  },
);

if (error.value || !data.value) {
  throw createError({
    statusCode: error.value?.statusCode ?? 404,
    statusMessage: error.value?.statusMessage ?? "Not Found",
    fatal: true,
  });
}

watch(error, (nextError) => {
  if (import.meta.client && nextError) {
    showError(
      createError({
        statusCode: nextError.statusCode ?? 404,
        statusMessage: nextError.statusMessage ?? "Not Found",
        fatal: true,
      }),
    );
  }
});

if (previewMode.value) {
  setSsrResponseHeaders({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
} else if (data.value.kind === "locked" || data.value.restricted || data.value.noIndex) {
  const headers: Record<string, string> = { "Cache-Control": "private, no-store" };
  if (data.value.kind === "locked" || data.value.noIndex) {
    headers["X-Robots-Tag"] = "noindex";
  }
  setSsrResponseHeaders(headers);
}

const readable = computed(() => (data.value?.kind === "readable" ? data.value : null));
const locked = computed(() => (data.value?.kind === "locked" ? data.value : null));

const articleTitle = computed(() => {
  if (locked.value) return locked.value.title;
  if (!readable.value) return "";
  return readable.value.post.title || t(locale.value, "untitled");
});

const livePostId = computed(() =>
  readable.value && readable.value.comments !== null ? readable.value.post.id : undefined,
);

const likeCount = ref(readable.value?.post.likeCount ?? 0);
const commentCount = ref(readable.value?.post.commentCount ?? 0);

watch(
  readable,
  (next) => {
    likeCount.value = next?.post.likeCount ?? 0;
    commentCount.value = next?.post.commentCount ?? 0;
  },
  { immediate: true },
);

onMounted(() => {
  if (livePostId.value) void recordArticleView(livePostId.value);
});

watch(livePostId, (nextId, prevId) => {
  if (import.meta.client && nextId && nextId !== prevId) {
    void recordArticleView(nextId);
  }
});

const KatexStyles = defineAsyncComponent({
  loader: () => import("~/components/public/KatexStyles.vue"),
  suspensible: false,
});
const UnlockCard = defineAsyncComponent(() => import("~/components/public/UnlockCard.vue"));

usePublicHead(() => {
  if (locked.value) {
    return {
      title: locked.value.title,
      noIndex: true,
    };
  }
  if (!readable.value) return {};
  return {
    title: articleTitle.value,
    description: readable.value.post.excerpt,
    cover: readable.value.post.cover?.url,
    article: true,
    noIndex: readable.value.noIndex,
    hasMermaid: readable.value.hasMermaid,
  };
});

async function handleUnlocked() {
  await refresh();
}
</script>

<template>
  <PublicColumns v-if="locked">
    <UnlockCard :id="locked.id" :title="locked.title" :locale="locale" @unlocked="handleUnlocked" />
  </PublicColumns>
  <ProseReader
    v-else-if="readable"
    :content-html="readable.post.contentHtml"
    :toc="readable.post.toc"
    :locale="locale"
    :prose-lang="detectTextLang(articleTitle + readable.post.excerpt, locale)"
    :has-mermaid="readable.hasMermaid"
  >
    <template #before-toc>
      <KatexStyles v-if="readable.hasMath" />
      <div
        v-if="readable.preview"
        class="mb-3 flex flex-wrap items-center gap-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
      >
        {{ t(locale, readable.preview === "draft" ? "draftPreview" : "adminStatusPublished") }}
        <NuxtLink
          external
          class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline"
          :to="`/admin/posts/${encodeURIComponent(readable.post.id)}`"
        >
          {{ t(locale, "backToEditor") }}
        </NuxtLink>
      </div>
      <header class="mb-6 md:mb-8">
        <Breadcrumbs v-if="readable.trail.length > 0" :locale="locale" :items="readable.trail" />
        <h1
          :lang="detectTextLang(articleTitle, locale)"
          :class="[
            'penria-post-title mb-3 w-fit font-serif font-reading-semibold leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]',
            detectTextLang(articleTitle, locale) === 'en'
              ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
              : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
            morphingPostSlug === slug && 'vt-post-title',
          ]"
        >
          {{ articleTitle }}
        </h1>
        <PostMetadata
          :linkable-tag-ids="readable.linkableTagIds"
          :post="readable.post"
          :locale="locale"
        />
        <div
          v-if="readable.comments !== null"
          class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [&>span]:inline-flex [&>span]:items-center [&>span]:whitespace-nowrap"
        >
          <span>{{ tf(locale, "viewsCount", { count: readable.post.viewCount ?? 0 }) }}</span>
          <span data-like-count>{{ tf(locale, "likesCount", { count: likeCount }) }}</span>
          <span data-comment-count>{{ tf(locale, "commentsCount", { count: commentCount }) }}</span>
        </div>
      </header>
      <figure v-if="readable.post.cover" class="article-cover m-0 mb-[22px] md:mb-7">
        <img
          class="block h-auto max-h-[min(44dvh,320px)] w-full rounded-[2px] object-cover md:max-h-[min(62dvh,520px)]"
          :src="readable.post.cover.url"
          :alt="articleTitle"
          :width="readable.post.cover.width ?? undefined"
          :height="readable.post.cover.height ?? undefined"
          decoding="async"
        >
      </figure>
    </template>

    <template #after-prose>
      <MotifFleuron v-if="effectiveMotif" :motif="effectiveMotif" />
      <nav
        v-if="readable.post.neighbors.prev || readable.post.neighbors.next"
        class="mt-8 grid grid-cols-1 gap-3 border-y border-hairline py-4 font-serif font-reading-regular text-[16px] leading-normal [overflow-wrap:anywhere] transition-[border-color] duration-180 ease-out sm:grid-cols-2 sm:gap-5"
        :aria-label="t(locale, 'adjacentNav')"
      >
        <div :class="!readable.post.neighbors.prev && 'hidden sm:block'">
          <NuxtLink
            v-if="readable.post.neighbors.prev"
            v-foresight="
              prefetchLink(`/posts/${encodeURIComponent(readable.post.neighbors.prev.slug)}`, 12)
            "
            class="block py-1 no-underline [overflow-wrap:anywhere] hover:no-underline sm:py-0"
            :to="`/posts/${encodeURIComponent(readable.post.neighbors.prev.slug)}`"
          >
            <span
              class="mb-[3px] block font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
            >
              <PagerLabel direction="prev">{{ t(locale, "adjacentPrev") }}</PagerLabel>
            </span>
            <span class="ink-link">{{
              readable.post.neighbors.prev.title || t(locale, "untitled")
            }}</span>
          </NuxtLink>
        </div>
        <div
          :class="[
            !readable.post.neighbors.next && 'hidden sm:block',
            readable.post.neighbors.prev &&
              readable.post.neighbors.next &&
              'border-t border-hairline pt-3 sm:border-t-0 sm:pt-0',
            'sm:text-end',
          ]"
        >
          <NuxtLink
            v-if="readable.post.neighbors.next"
            v-foresight="
              prefetchLink(`/posts/${encodeURIComponent(readable.post.neighbors.next.slug)}`, 12)
            "
            class="block py-1 no-underline [overflow-wrap:anywhere] hover:no-underline sm:py-0"
            :to="`/posts/${encodeURIComponent(readable.post.neighbors.next.slug)}`"
          >
            <span
              class="mb-[3px] block font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
            >
              <PagerLabel direction="next">{{ t(locale, "adjacentNext") }}</PagerLabel>
            </span>
            <span class="ink-link">{{
              readable.post.neighbors.next.title || t(locale, "untitled")
            }}</span>
          </NuxtLink>
        </div>
      </nav>
      <ArticleEngagement
        v-if="readable.comments !== null"
        :key="readable.post.id"
        :messages="engagementMessages(locale)"
        :target-id="readable.post.id"
        target-kind="post"
        :allow-comments="Boolean(readable.post.allowComments)"
        :initial-comments="readable.comments"
        :policy="site.comments"
        :initial-likes="readable.post.likeCount ?? 0"
        :initial-count="readable.post.commentCount ?? 0"
        @update:like-count="likeCount = $event"
        @update:comment-count="commentCount = $event"
      />
    </template>
  </ProseReader>
</template>
