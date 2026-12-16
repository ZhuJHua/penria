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
  <div v-if="data" class="mx-auto min-w-0 max-w-[var(--stream)]">
    <header class="mb-8">
      <Breadcrumbs :locale="locale" :items="data.ancestors" />
      <h1
        :class="[
          'font-serif font-reading-semibold leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]',
          locale === 'en'
            ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
            : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
        ]"
      >
        {{ data.category.name }}
      </h1>
      <p
        v-if="data.category.description"
        :class="[
          'mt-2.5 mb-4 font-serif font-reading-regular text-[16px] text-secondary [overflow-wrap:anywhere]',
          locale === 'en' ? 'leading-[1.6]' : 'leading-[1.75]',
        ]"
      >
        {{ data.category.description }}
      </p>
      <nav class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <NuxtLink
          class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
          to="/categories"
        >
          {{ t(locale, "browseAll") }}
        </NuxtLink>
        <NuxtLink
          v-for="child in data.children"
          :key="child.id"
          class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
          :to="`/categories/${encodeURIComponent(child.slug)}`"
        >
          {{ child.name }}
        </NuxtLink>
      </nav>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
