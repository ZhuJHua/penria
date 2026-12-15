<script setup lang="ts">
import { t } from "#shared/i18n";
import type { PublicTagDetailResponse } from "#shared/lib/public-types";
import PostStream from "~/components/public/PostStream.vue";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const [, { data, error }] = await Promise.all([
  ready,
  useAsyncData<PublicTagDetailResponse>(
    () => `public-tag-${slug.value}`,
    () =>
      requestFetch<PublicTagDetailResponse>(`/api/public/tags/${encodeURIComponent(slug.value)}`),
    { watch: [slug] },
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

const title = computed(() => (data.value ? `#${data.value.tag.name}` : ""));
usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <div v-if="data" class="stream">
    <header class="page-head">
      <h1 class="page-title">{{ title }}</h1>
      <NuxtLink class="quiet" to="/categories">{{ t(locale, "browseAll") }}</NuxtLink>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
