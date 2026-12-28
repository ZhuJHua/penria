<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { storeToRefs } from "pinia";
import type { PublicCategoryDetailResponse } from "#shared/contracts";
import { t } from "#shared/i18n";
import Breadcrumbs from "~/components/public/Breadcrumbs.vue";
import PostStream from "~/components/public/PostStream.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({ layout: "public", publicRail: "sidebar", viewTransition: true });

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const { data, error } = await useAsyncData<PublicCategoryDetailResponse>(
  () => `public-category-${slug.value}`,
  () =>
    requestFetch<PublicCategoryDetailResponse>(
      `/api/public/categories/${encodeURIComponent(slug.value)}`,
    ),
  {
    watch: [slug],
    getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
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

usePublicHead(() => ({
  title: data.value?.category.name,
  description: data.value?.category.description,
}));
</script>

<template>
  <div v-if="data" class="min-w-0">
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
      <nav
        v-if="data.children.length > 0"
        class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"
        :aria-label="t(locale, 'subcategories')"
      >
        <NuxtLink
          v-for="child in data.children"
          :key="child.id"
          v-foresight="prefetchLink(`/categories/${encodeURIComponent(child.slug)}`, 4)"
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline md:min-h-[34px]"
          :to="`/categories/${encodeURIComponent(child.slug)}`"
        >
          {{ child.name }}
        </NuxtLink>
      </nav>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
