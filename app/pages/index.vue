<script setup lang="ts">
import { ChevronDown } from "lucide-vue-next";
import { t, tf } from "#shared/i18n";
import type { PublicHomeResponse } from "#shared/lib/public-types";
import BookmarkDirectory from "~/components/public/BookmarkDirectory.vue";
import ListingError from "~/components/public/ListingError.vue";
import PostStream from "~/components/public/PostStream.vue";
import SiteCaption from "~/components/public/SiteCaption.vue";
import { checkListingError } from "~/utils/listing";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, site, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const pageParam = computed(() => {
  const raw = Number(route.query.page);
  return Number.isSafeInteger(raw) && raw > 1 ? raw : 1;
});

const [, { data, error, refresh }] = await Promise.all([
  ready,
  useAsyncData<PublicHomeResponse>(
    "public-home",
    () =>
      requestFetch<PublicHomeResponse>("/api/public/home", {
        query: pageParam.value > 1 ? { page: pageParam.value } : undefined,
      }),
    { watch: [pageParam] },
  ),
]);
checkListingError(error.value);

const current = computed(() => data.value?.front.pagination.page ?? 1);
const totalPages = computed(() => data.value?.front.pagination.totalPages ?? 1);
const posts = computed(() => {
  const front = data.value?.front;
  if (!front) return [];
  return current.value === 1
    ? [...(front.lead ? [front.lead] : []), ...front.briefs, ...front.recent]
    : front.recent;
});
const taxonomy = computed(
  () => data.value?.taxonomy ?? { categories: [], categoryTree: [], tags: [] },
);
const siteInfo = computed(() =>
  data.value?.stats ? { ...data.value.stats, startedAt: site.value.startedAt } : undefined,
);

usePublicHead(() => ({
  pageNumber: current.value,
}));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <div v-else class="home-layout home-width">
    <section class="home-feed">
      <h1 class="sr-only">{{ tf(locale, "homeHeading", { site: site.title }) }}</h1>
      <p v-if="site.description.trim()" class="site-tagline meta">{{ site.description }}</p>
      <PostStream :posts="posts" :locale="locale" :show-pins="current === 1" />
      <nav v-if="totalPages > 1" class="pagination" :aria-label="t(locale, 'navArticles')">
        <span>
          <NuxtLink
            v-if="current > 1"
            class="quiet"
            rel="prev"
            :to="current === 2 ? '/' : `/?page=${current - 1}`"
          >
            {{ t(locale, "paginationPrev") }}
          </NuxtLink>
        </span>
        <span class="meta">
          {{ tf(locale, "paginationPage", { page: current, total: totalPages }) }}
        </span>
        <span>
          <NuxtLink
            v-if="current < totalPages"
            class="quiet"
            rel="next"
            :to="`/?page=${current + 1}`"
          >
            {{ t(locale, "paginationNext") }}
          </NuxtLink>
        </span>
      </nav>
    </section>
    <aside class="home-index" :aria-label="t(locale, 'bookmarkIndex')">
      <SiteCaption :site="site" :locale="locale" />
      <details class="home-bookmarks-mobile">
        <summary>
          {{ t(locale, "browseBookmarks") }}
          <ChevronDown
            :size="16"
            :stroke-width="1.65"
            class="od-icon toc-chevron"
            aria-hidden="true"
          />
        </summary>
        <BookmarkDirectory
          :locale="locale"
          :category-tree="taxonomy.categoryTree"
          :tags="taxonomy.tags"
          :stats="siteInfo"
          compact
        />
      </details>
      <div class="home-index-desktop">
        <BookmarkDirectory
          :locale="locale"
          :category-tree="taxonomy.categoryTree"
          :tags="taxonomy.tags"
          :stats="siteInfo"
          compact
        />
      </div>
    </aside>
  </div>
</template>
