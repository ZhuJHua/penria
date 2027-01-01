<script setup lang="ts">
import { Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import type { PublicCategoryDetailResponse } from "#shared/contracts";
import { t } from "#shared/i18n";
import LinkButton from "~/components/app/LinkButton.vue";
import Breadcrumbs from "~/components/public/Breadcrumbs.vue";
import PostStream from "~/components/public/PostStream.vue";
import { useSiteStore } from "~/stores/site";
import { categoryRequest } from "~/utils/public-request";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const publicFetch = usePublicFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const { data, error } = await useAsyncData<PublicCategoryDetailResponse>(
  () => categoryRequest(slug.value).key,
  () => publicFetch(categoryRequest(slug.value)),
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
      <Heading :level="1">
        {{ data.category.name }}
      </Heading>
      <p
        v-if="data.category.description"
        :class="[
          'mt-2.5 mb-4 font-serif font-reading-regular text-body text-secondary [overflow-wrap:anywhere]',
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
        <LinkButton
          v-for="child in data.children"
          :key="child.id"
          variant="quiet"
          class="hover:not-disabled:no-underline"
          :href="`/categories/${encodeURIComponent(child.slug)}`"
        >
          {{ child.name }}
        </LinkButton>
      </nav>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
