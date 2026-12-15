<script setup lang="ts">
import { t } from "#shared/i18n";
import type { PublicCategoryDetailResponse } from "#shared/lib/public-types";
import Breadcrumbs from "~/components/public/Breadcrumbs.vue";
import PostStream from "~/components/public/PostStream.vue";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const [, { data, error }] = await Promise.all([
  ready,
  useAsyncData<PublicCategoryDetailResponse>(
    () => `public-category-${slug.value}`,
    () =>
      requestFetch<PublicCategoryDetailResponse>(
        `/api/public/categories/${encodeURIComponent(slug.value)}`,
      ),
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

usePublicHead(() => ({
  title: data.value?.category.name,
  description: data.value?.category.description,
}));
</script>

<template>
  <div v-if="data" class="stream">
    <header class="page-head">
      <Breadcrumbs :locale="locale" :items="data.ancestors" />
      <h1 class="page-title">{{ data.category.name }}</h1>
      <p v-if="data.category.description" class="entry-excerpt">{{ data.category.description }}</p>
      <nav class="od-cluster">
        <NuxtLink class="quiet" to="/categories">{{ t(locale, "browseAll") }}</NuxtLink>
        <NuxtLink
          v-for="child in data.children"
          :key="child.id"
          class="quiet"
          :to="`/categories/${encodeURIComponent(child.slug)}`"
        >
          {{ child.name }}
        </NuxtLink>
      </nav>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
