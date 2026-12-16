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
  <div
    v-else
    class="mx-auto grid min-w-0 max-w-[var(--stream)] grid-cols-1 items-start gap-6 lg:max-w-[var(--home-measure)] lg:grid-cols-[minmax(0,var(--stream))_var(--bookmark-rail)] lg:justify-between lg:gap-5"
  >
    <section class="min-w-0">
      <h1 class="sr-only">{{ tf(locale, "homeHeading", { site: site.title }) }}</h1>
      <p
        v-if="site.description.trim()"
        class="mb-6 pb-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [overflow-wrap:anywhere]"
      >
        {{ site.description }}
      </p>
      <PostStream :posts="posts" :locale="locale" :show-pins="current === 1" />
      <nav
        v-if="totalPages > 1"
        class="mt-6 flex items-center justify-between gap-4 border-t border-hairline pt-4"
        :aria-label="t(locale, 'navArticles')"
      >
        <span>
          <NuxtLink
            v-if="current > 1"
            class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
            rel="prev"
            :to="current === 2 ? '/' : `/?page=${current - 1}`"
          >
            {{ t(locale, "paginationPrev") }}
          </NuxtLink>
        </span>
        <span
          class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
        >
          {{ tf(locale, "paginationPage", { page: current, total: totalPages }) }}
        </span>
        <span>
          <NuxtLink
            v-if="current < totalPages"
            class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
            rel="next"
            :to="`/?page=${current + 1}`"
          >
            {{ t(locale, "paginationNext") }}
          </NuxtLink>
        </span>
      </nav>
    </section>
    <aside
      class="min-w-0 lg:sticky lg:top-[calc(var(--header-height)+24px)] lg:max-h-[calc(100dvh-var(--header-height)-40px)] lg:overflow-y-auto lg:overscroll-contain lg:py-0.5 lg:no-scrollbar"
      :aria-label="t(locale, 'bookmarkIndex')"
    >
      <SiteCaption :site="site" :locale="locale" />
      <details class="group border-y border-hairline lg:hidden">
        <summary
          class="flex min-h-11 list-none items-center gap-2 font-sans font-ui-medium text-[14px] leading-normal text-secondary [&::-webkit-details-marker]:hidden"
        >
          {{ t(locale, "browseBookmarks") }}
          <ChevronDown
            :size="16"
            :stroke-width="1.65"
            class="ml-auto size-4 shrink-0 transition-transform duration-160 ease-ink group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <BookmarkDirectory
          :locale="locale"
          :category-tree="taxonomy.categoryTree"
          :tags="taxonomy.tags"
          :stats="siteInfo"
          compact
          mobile
        />
      </details>
      <div class="hidden lg:block">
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
