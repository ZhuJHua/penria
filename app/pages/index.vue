<script setup lang="ts">
import { storeToRefs } from "pinia";
import type { PublicHomeResponse } from "#shared/contracts";
import { t, tf } from "#shared/i18n";
import ListingError from "~/components/public/ListingError.vue";
import PagerNav from "~/components/public/PagerNav.vue";
import PostStream from "~/components/public/PostStream.vue";
import SiteCaption from "~/components/public/SiteCaption.vue";
import { useSiteStore } from "~/stores/site";
import { checkListingError } from "~/utils/listing";
import { homeRequest, parseHomePage } from "~/utils/public-request";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const route = useRoute();
const { site, locale } = storeToRefs(useSiteStore());
const publicFetch = usePublicFetch();

const pageParam = computed(() => parseHomePage(route.query));

const { data, error, pending, refresh } = await useAsyncData<PublicHomeResponse>(
  () => homeRequest(pageParam.value).key,
  () => publicFetch(homeRequest(pageParam.value)),
  {
    watch: [pageParam],
    getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
  },
);
checkListingError(error.value);

watch(pageParam, () => {
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
});

const current = computed(() => data.value?.front.pagination.page ?? 1);
const totalPages = computed(() => data.value?.front.pagination.totalPages ?? 1);
const posts = computed(() => {
  const front = data.value?.front;
  if (!front) return [];
  return current.value === 1
    ? [...(front.lead ? [front.lead] : []), ...front.briefs, ...front.recent]
    : front.recent;
});

usePublicHead(() => ({
  pageNumber: current.value,
}));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <section
    v-else
    :aria-busy="pending || undefined"
    :class="['min-w-0 transition-opacity duration-fast ease-ink', pending && 'opacity-60']"
  >
    <h1 class="sr-only">{{ tf(locale, "homeHeading", { site: site.title }) }}</h1>
    <SiteCaption :site="site" :locale="locale" class="mb-5 lg:hidden" />
    <p v-if="site.description.trim()" class="mb-6 pb-2 type-meta [overflow-wrap:anywhere]">
      {{ site.description }}
    </p>
    <PostStream :posts="posts" :locale="locale" :show-pins="current === 1" />
    <PagerNav
      v-if="totalPages > 1"
      :locale="locale"
      :label="t(locale, 'navArticles')"
      :status="tf(locale, 'paginationPage', { page: current, total: totalPages })"
      :prev="current > 1 ? (current === 2 ? '/' : `/?page=${current - 1}`) : undefined"
      :next="current < totalPages ? `/?page=${current + 1}` : undefined"
    />
  </section>
</template>
