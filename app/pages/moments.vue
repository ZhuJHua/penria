<script setup lang="ts">
import "~/assets/css/prose.css";
import { vForesight } from "@foresightjs/vue";
import { Lock, X } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { PublicMomentsResponse } from "#shared/contracts";
import { formatIsoDate, t } from "#shared/i18n";
import ListingError from "~/components/public/ListingError.vue";
import PagerLabel from "~/components/ui/PagerLabel.vue";
import { useSiteStore } from "~/stores/site";
import { checkListingError } from "~/utils/listing";
import { enhanceMediaLightbox } from "~/utils/media-lightbox";

definePageMeta({ layout: "public", publicRail: "sidebar", viewTransition: true });

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();
const requestFetch = useRequestFetch();

const queryParams = computed(() => {
  const query: Record<string, string> = {};
  if (typeof route.query.tag === "string" && route.query.tag) query.tag = route.query.tag;
  if (typeof route.query.page === "string" && route.query.page) query.page = route.query.page;
  return query;
});

const { data, error, pending, refresh } = await useAsyncData<PublicMomentsResponse>(
  () => `public-moments-${queryParams.value.tag ?? ""}-${queryParams.value.page ?? "1"}`,
  () => requestFetch<PublicMomentsResponse>("/api/public/moments", { query: queryParams.value }),
  {
    watch: [queryParams],
    getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
  },
);
checkListingError(error.value);

watch(
  () => `${queryParams.value.tag ?? ""}:${queryParams.value.page ?? ""}`,
  () => {
    if (import.meta.client) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  },
);

if (data.value?.redirectTo) {
  await navigateTo(data.value.redirectTo, { redirectCode: 302, replace: true });
}

watch(data, (next) => {
  if (import.meta.client && next?.redirectTo) {
    void navigateTo(next.redirectTo, { replace: true });
  }
});

function buildHref(page: number, filter?: string | null) {
  const params = new URLSearchParams();
  if (filter) params.set("tag", filter);
  if (page > 1) params.set("page", String(page));
  return `/moments${params.size ? `?${params}` : ""}`;
}

const items = computed(() => data.value?.items ?? []);
const tags = computed(() => data.value?.tags ?? []);
const activeTag = computed(() => data.value?.tag ?? null);
const current = computed(() => data.value?.page ?? 1);
const hasNext = computed(() => data.value?.hasNext ?? false);
const title = computed(() => t(locale.value, "navMoments"));
const streamRef = ref<HTMLElement | null>(null);

watch(
  streamRef,
  (el, _, onCleanup) => {
    if (import.meta.client && el) {
      onCleanup(enhanceMediaLightbox(el, { getLocale: () => locale.value }));
    }
  },
  { immediate: true, flush: "post" },
);

usePublicHead(() => ({
  title: title.value,
  pageNumber: current.value,
}));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <div
    v-else
    ref="streamRef"
    :aria-busy="pending || undefined"
    :class="['min-w-0 transition-opacity duration-160 ease-ink', pending && 'opacity-60']"
  >
    <header class="mb-8">
      <h1
        :class="[
          'font-serif font-reading-semibold leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]',
          locale === 'en'
            ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
            : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
        ]"
      >
        {{ title }}
      </h1>
      <nav
        v-if="activeTag || tags.length > 0"
        class="mt-3 flex flex-wrap gap-x-3.5 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [overflow-wrap:anywhere]"
        :aria-label="t(locale, 'editorMetaTags')"
      >
        <NuxtLink
          v-if="activeTag"
          v-foresight="prefetchLink('/moments', 4)"
          class="inline-flex flex-wrap items-center gap-1.5 py-1 no-underline transition-colors duration-160 ease-ink hover:text-ink"
          to="/moments"
          :aria-label="t(locale, 'clearTag')"
        >
          #{{ activeTag }}
          <X :size="15" class="size-[15px] shrink-0" aria-hidden="true" />
        </NuxtLink>
        <template v-else>
          <NuxtLink
            v-for="name in tags"
            :key="name"
            v-foresight="prefetchLink(buildHref(1, name), 4)"
            class="py-1 no-underline transition-colors duration-160 ease-ink hover:text-ink"
            :to="buildHref(1, name)"
          >
            #{{ name }}
          </NuxtLink>
        </template>
      </nav>
    </header>

    <p v-if="!items.length" class="py-5 text-metadata">{{ t(locale, "momentsEmpty") }}</p>

    <article
      v-for="note in items"
      :key="note.id"
      class="moment relative border-l border-hairline pb-[clamp(26px,5vw,42px)] pl-[22px] before:absolute before:top-[7px] before:left-[-3.5px] before:size-1.5 before:rounded-full before:bg-sand-9 before:content-[''] last-of-type:border-transparent"
    >
      <header
        class="flex flex-wrap items-center gap-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
      >
        <time :datetime="note.createdAt">{{ formatIsoDate(note.createdAt) }}</time>
        <span
          v-if="note.pinned"
          class="inline-flex items-center text-[12px] leading-normal tracking-[0.08em] text-metadata"
        >
          {{ t(locale, "pinnedNote") }}
        </span>
        <span
          v-if="note.visibility === 'private'"
          class="inline-flex flex-wrap items-center gap-1.5"
        >
          <Lock :size="14" class="size-3.5 shrink-0" aria-hidden="true" />
          {{ t(locale, "visibilityPrivate") }}
        </span>
      </header>
      <div class="penria-prose" v-html="note.contentHtml" />
      <footer
        v-if="note.tags.length > 0"
        class="mt-3 flex flex-wrap gap-x-3.5 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums [overflow-wrap:anywhere]"
      >
        <NuxtLink
          v-for="name in note.tags"
          :key="name"
          class="py-1 no-underline transition-colors duration-160 ease-ink hover:text-ink"
          :to="buildHref(1, name)"
        >
          #{{ name }}
        </NuxtLink>
      </footer>
    </article>

    <nav
      v-if="current > 1 || hasNext"
      class="mt-6 flex items-center justify-between gap-4 border-t border-hairline pt-4"
      :aria-label="title"
    >
      <span>
        <NuxtLink
          v-if="current > 1"
          v-foresight="prefetchLink(buildHref(current - 1, activeTag))"
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline md:min-h-[34px]"
          rel="prev"
          :to="buildHref(current - 1, activeTag)"
        >
          <PagerLabel direction="prev">{{ t(locale, "paginationPrev") }}</PagerLabel>
        </NuxtLink>
      </span>
      <span class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ current }}
      </span>
      <span>
        <NuxtLink
          v-if="hasNext"
          v-foresight="prefetchLink(buildHref(current + 1, activeTag))"
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline md:min-h-[34px]"
          rel="next"
          :to="buildHref(current + 1, activeTag)"
        >
          <PagerLabel direction="next">{{ t(locale, "paginationNext") }}</PagerLabel>
        </NuxtLink>
      </span>
    </nav>
  </div>
</template>
