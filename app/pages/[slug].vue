<script setup lang="ts">
import { Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import type { PublicPageResponse } from "#shared/contracts";
import { detectTextLang, engagementMessages, t } from "#shared/i18n";
import ArticleEngagement from "~/components/public/ArticleEngagement.vue";
import MotifFleuron from "~/components/public/motif/MotifFleuron.vue";
import ProseReader from "~/components/public/ProseReader.vue";
import { useSiteStore } from "~/stores/site";
import { pageRequest } from "~/utils/public-request";
import { setSsrResponseHeaders } from "~/utils/ssr";

definePageMeta({ layout: "public" });

const route = useRoute();
const { site, locale, effectiveMotif } = storeToRefs(useSiteStore());
const publicFetch = usePublicFetch();

const slug = computed(() => String(route.params.slug ?? ""));
const previewMode = computed(() => (route.query.preview === "draft" ? "draft" : undefined));

const { data, error } = await useAsyncData<PublicPageResponse>(
  () => pageRequest(slug.value).key,
  () =>
    publicFetch({
      ...pageRequest(slug.value),
      query: previewMode.value ? { preview: previewMode.value } : undefined,
    }),
  {
    watch: [slug, previewMode],
    getCachedData: (key, app) =>
      previewMode.value ? undefined : (app.payload.data[key] ?? app.static.data[key]),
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

if (data.value.preview) {
  setSsrResponseHeaders({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
}

const KatexStyles = defineAsyncComponent(() => import("~/components/public/KatexStyles.vue"));

usePublicHead(() => {
  if (!data.value) return {};
  return {
    title: data.value.page.title,
    noIndex: data.value.noIndex,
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
      <KatexStyles v-if="data.hasMath" />
      <NuxtLink
        v-if="data.preview"
        external
        class="mb-3 inline-flex min-h-quiet items-center justify-center gap-1.5 font-sans font-ui-medium text-meta leading-[1.65] tracking-[0.02em] text-secondary no-underline transition-colors duration-fast ease-ink hover:text-ink hover:underline"
        :to="`/admin/pages/${encodeURIComponent(data.page.id)}`"
      >
        {{ t(locale, "backToEditor") }}
      </NuxtLink>
      <header class="mb-6 md:mb-8">
        <Heading :level="1" :lang="detectTextLang(data.page.title, locale)" class="mb-3">
          {{ data.page.title }}
        </Heading>
      </header>
    </template>

    <template #after-prose>
      <MotifFleuron v-if="effectiveMotif" :motif="effectiveMotif" />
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
