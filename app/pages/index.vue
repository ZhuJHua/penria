<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { storeToRefs } from "pinia";
import type { PublicHomeResponse } from "#shared/contracts";
import { t, tf } from "#shared/i18n";
import ListingError from "~/components/public/ListingError.vue";
import PostStream from "~/components/public/PostStream.vue";
import SiteCaption from "~/components/public/SiteCaption.vue";
import PagerLabel from "~/components/ui/PagerLabel.vue";
import { useSiteStore } from "~/stores/site";
import { checkListingError } from "~/utils/listing";

definePageMeta({ layout: "public", publicRail: "sidebar", viewTransition: true });

const route = useRoute();
const { site, locale } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();
const requestFetch = useRequestFetch();

const pageParam = computed(() => {
  const raw = Number(route.query.page);
  return Number.isSafeInteger(raw) && raw > 1 ? raw : 1;
});

const { data, error, pending, refresh } = await useAsyncData<PublicHomeResponse>(
  () => `public-home-${pageParam.value}`,
  () =>
    requestFetch<PublicHomeResponse>("/api/public/home", {
      query: pageParam.value > 1 ? { page: pageParam.value } : undefined,
    }),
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
    :class="['min-w-0 transition-opacity duration-160 ease-ink', pending && 'opacity-60']"
  >
    <h1 class="sr-only">{{ tf(locale, "homeHeading", { site: site.title }) }}</h1>
    <SiteCaption :site="site" :locale="locale" class="mb-5 lg:hidden" />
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
          v-foresight="prefetchLink(current === 2 ? '/' : `/?page=${current - 1}`)"
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline md:min-h-[34px]"
          rel="prev"
          :to="current === 2 ? '/' : `/?page=${current - 1}`"
        >
          <PagerLabel direction="prev">{{ t(locale, "paginationPrev") }}</PagerLabel>
        </NuxtLink>
      </span>
      <span class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ tf(locale, "paginationPage", { page: current, total: totalPages }) }}
      </span>
      <span>
        <NuxtLink
          v-if="current < totalPages"
          v-foresight="prefetchLink(`/?page=${current + 1}`)"
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline md:min-h-[34px]"
          rel="next"
          :to="`/?page=${current + 1}`"
        >
          <PagerLabel direction="next">{{ t(locale, "paginationNext") }}</PagerLabel>
        </NuxtLink>
      </span>
    </nav>
  </section>
</template>
