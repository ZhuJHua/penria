<script setup lang="ts">
import { detectTextLang, engagementMessages, t } from "#shared/i18n";
import type { PublicPageResponse } from "#shared/lib/public-types";
import ArticleEngagement from "~/components/public/ArticleEngagement.vue";
import ProseReader from "~/components/public/ProseReader.vue";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, site, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));
const previewMode = computed(() => (route.query.preview === "draft" ? "draft" : undefined));

const [, { data, error }] = await Promise.all([
  ready,
  useAsyncData<PublicPageResponse>(
    () => `public-page-${slug.value}`,
    () =>
      requestFetch<PublicPageResponse>(`/api/public/pages/${encodeURIComponent(slug.value)}`, {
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

if (data.value.preview) {
  setSsrResponseHeaders({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
}

const katexCssHref = ref<string | undefined>(
  data.value?.hasMath ? (await import("katex/dist/katex.min.css?url")).default : undefined,
);

watch(
  () => data.value?.hasMath,
  async (hasMath) => {
    katexCssHref.value = hasMath
      ? (await import("katex/dist/katex.min.css?url")).default
      : undefined;
  },
);

usePublicHead(() => {
  if (!data.value) return {};
  return {
    title: data.value.page.title,
    noIndex: data.value.noIndex,
    katexCssHref: katexCssHref.value,
    hasMermaid: data.value.hasMermaid,
  };
});
</script>

<template>
  <ProseReader
    v-if="data"
    :content-html="data.page.contentHtml"
    :toc="data.page.tocJson"
    :locale="locale"
    :prose-lang="detectTextLang(data.page.title, locale)"
    :has-mermaid="data.hasMermaid"
  >
    <template #before-toc>
      <NuxtLink
        v-if="data.preview"
        class="quiet meta"
        :to="`/admin/pages/${encodeURIComponent(data.page.id)}`"
      >
        {{ t(locale, "backToEditor") }}
      </NuxtLink>
      <header class="article-header">
        <h1 class="article-title">{{ data.page.title }}</h1>
      </header>
    </template>

    <template #after-prose>
      <ArticleEngagement
        v-if="data.comments !== null"
        :key="data.page.id"
        target-kind="page"
        :target-id="data.page.id"
        :messages="engagementMessages(locale)"
        :allow-comments="true"
        :initial-comments="data.comments"
        :policy="site.comments"
        :initial-likes="0"
        :initial-count="data.comments.length"
      />
    </template>
  </ProseReader>
</template>
