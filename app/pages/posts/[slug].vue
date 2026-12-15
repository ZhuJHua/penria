<script setup lang="ts">
import { detectTextLang, engagementMessages, t, tf } from "#shared/i18n";
import type { PublicPostResponse } from "#shared/lib/public-types";
import ArticleEngagement from "~/components/public/ArticleEngagement.vue";
import Breadcrumbs from "~/components/public/Breadcrumbs.vue";
import PostMetadata from "~/components/public/PostMetadata.vue";
import ProseReader from "~/components/public/ProseReader.vue";
import UnlockCard from "~/components/public/UnlockCard.vue";
import { recordArticleView } from "~/utils/visitor";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, site, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));
const previewMode = computed(() =>
  typeof route.query.preview === "string" && route.query.preview ? route.query.preview : undefined,
);

const [, { data, error, refresh }] = await Promise.all([
  ready,
  useAsyncData<PublicPostResponse>(
    () => `public-post-${slug.value}`,
    () =>
      requestFetch<PublicPostResponse>(`/api/public/posts/${encodeURIComponent(slug.value)}`, {
        query: previewMode.value ? { preview: previewMode.value } : undefined,
      }),
    { watch: [slug, previewMode] },
  ),
]);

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

const likeCount = ref(readable.value?.article?.post.likeCount ?? 0);
const commentCount = ref(readable.value?.article?.post.commentCount ?? 0);

watch(
  readable,
  (next) => {
    likeCount.value = next?.article?.post.likeCount ?? 0;
    commentCount.value = next?.article?.post.commentCount ?? 0;
  },
  { immediate: true },
);

onMounted(() => {
  const articleId = readable.value?.article?.post.id;
  if (articleId) void recordArticleView(articleId);
});

watch(
  () => readable.value?.article?.post.id,
  (nextId, prevId) => {
    if (import.meta.client && nextId && nextId !== prevId) {
      void recordArticleView(nextId);
    }
  },
);

const katexCssHref = ref<string | undefined>(
  readable.value?.hasMath ? (await import("katex/dist/katex.min.css?url")).default : undefined,
);

watch(
  () => readable.value?.hasMath,
  async (hasMath) => {
    katexCssHref.value = hasMath
      ? (await import("katex/dist/katex.min.css?url")).default
      : undefined;
  },
);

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
    katexCssHref: katexCssHref.value,
    hasMermaid: readable.value.hasMermaid,
  };
});

async function handleUnlocked() {
  await refresh();
}
</script>

<template>
  <UnlockCard
    v-if="locked"
    :id="locked.id"
    :title="locked.title"
    :locale="locale"
    @unlocked="handleUnlocked"
  />
  <ProseReader
    v-else-if="readable"
    :content-html="readable.post.contentHtml"
    :toc="readable.post.toc"
    :locale="locale"
    :prose-lang="detectTextLang(articleTitle + readable.post.excerpt, locale)"
    :has-mermaid="readable.hasMermaid"
  >
    <template #before-toc>
      <div v-if="readable.preview" class="od-cluster meta">
        {{ t(locale, readable.preview === "draft" ? "draftPreview" : "adminStatusPublished") }}
        <NuxtLink class="quiet" :to="`/admin/posts/${encodeURIComponent(readable.post.id)}`">
          {{ t(locale, "backToEditor") }}
        </NuxtLink>
      </div>
      <header class="article-header">
        <Breadcrumbs v-if="readable.trail.length > 0" :locale="locale" :items="readable.trail" />
        <h1 class="article-title" :lang="detectTextLang(articleTitle, locale)">
          {{ articleTitle }}
        </h1>
        <PostMetadata
          :linkable-tag-ids="readable.linkableTagIds"
          :post="readable.post"
          :locale="locale"
        />
        <div v-if="readable.article" class="article-stats meta">
          <span>{{
            tf(locale, "viewsCount", { count: readable.article.post.viewCount ?? 0 })
          }}</span>
          <span data-like-count>{{ tf(locale, "likesCount", { count: likeCount }) }}</span>
          <span data-comment-count>{{ tf(locale, "commentsCount", { count: commentCount }) }}</span>
        </div>
      </header>
      <figure v-if="readable.post.cover" class="article-cover">
        <img
          :src="readable.post.cover.url"
          :alt="articleTitle"
          :width="readable.post.cover.width ?? undefined"
          :height="readable.post.cover.height ?? undefined"
          decoding="async"
        >
      </figure>
    </template>

    <template #after-prose>
      <nav
        v-if="readable.post.neighbors.prev || readable.post.neighbors.next"
        class="adjacent"
        :aria-label="t(locale, 'adjacentNav')"
      >
        <div>
          <NuxtLink
            v-if="readable.post.neighbors.prev"
            :to="`/posts/${encodeURIComponent(readable.post.neighbors.prev.slug)}`"
          >
            <span class="meta">{{ t(locale, "adjacentPrev") }}</span>
            {{ readable.post.neighbors.prev.title || t(locale, "untitled") }}
          </NuxtLink>
        </div>
        <div>
          <NuxtLink
            v-if="readable.post.neighbors.next"
            :to="`/posts/${encodeURIComponent(readable.post.neighbors.next.slug)}`"
          >
            <span class="meta">{{ t(locale, "adjacentNext") }}</span>
            {{ readable.post.neighbors.next.title || t(locale, "untitled") }}
          </NuxtLink>
        </div>
      </nav>
      <ArticleEngagement
        v-if="readable.article"
        :key="readable.post.id"
        :messages="engagementMessages(locale)"
        :target-id="readable.post.id"
        target-kind="post"
        :allow-comments="Boolean(readable.article.post.allowComments)"
        :initial-comments="readable.article.comments"
        :policy="site.comments"
        :initial-likes="readable.article.post.likeCount ?? 0"
        :initial-count="readable.article.post.commentCount ?? 0"
        @update:like-count="likeCount = $event"
        @update:comment-count="commentCount = $event"
      />
    </template>
  </ProseReader>
</template>
