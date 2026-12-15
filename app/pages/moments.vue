<script setup lang="ts">
import { Lock, X } from "lucide-vue-next";
import { formatIsoDate, t } from "#shared/i18n";
import type { PublicMomentsResponse } from "#shared/lib/public-types";

import ListingError from "~/components/public/ListingError.vue";
import { checkListingError } from "~/utils/listing";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const queryParams = computed(() => {
  const query: Record<string, string> = {};
  if (typeof route.query.tag === "string" && route.query.tag) query.tag = route.query.tag;
  if (typeof route.query.page === "string" && route.query.page) query.page = route.query.page;
  return query;
});

const [, { data, error, refresh }] = await Promise.all([
  ready,
  useAsyncData<PublicMomentsResponse>(
    "public-moments",
    () => requestFetch<PublicMomentsResponse>("/api/public/moments", { query: queryParams.value }),
    { watch: [queryParams] },
  ),
]);
checkListingError(error.value);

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

usePublicHead(() => ({
  title: title.value,
  pageNumber: current.value,
}));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <div v-else class="stream moments">
    <header class="page-head">
      <h1 class="page-title">{{ title }}</h1>
      <nav
        v-if="activeTag || tags.length > 0"
        class="moment-tags meta"
        :aria-label="t(locale, 'editorMetaTags')"
      >
        <NuxtLink
          v-if="activeTag"
          class="od-cluster"
          to="/moments"
          :aria-label="t(locale, 'clearTag')"
        >
          #{{ activeTag }}
          <X :size="15" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </NuxtLink>
        <template v-else>
          <NuxtLink v-for="name in tags" :key="name" :to="buildHref(1, name)">
            #{{ name }}
          </NuxtLink>
        </template>
      </nav>
    </header>

    <p v-if="!items.length" class="empty">{{ t(locale, "momentsEmpty") }}</p>

    <article v-for="note in items" :key="note.id" class="moment">
      <header class="meta od-cluster">
        <time :datetime="note.createdAt">{{ formatIsoDate(note.createdAt) }}</time>
        <span v-if="note.pinned" class="entry-note">{{ t(locale, "pinnedNote") }}</span>
        <span v-if="note.visibility === 'private'" class="od-cluster">
          <Lock :size="14" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
          {{ t(locale, "visibilityPrivate") }}
        </span>
      </header>
      <div class="penria-prose" v-html="note.contentHtml" />
      <footer v-if="note.tags.length > 0" class="moment-tags meta">
        <NuxtLink v-for="name in note.tags" :key="name" :to="buildHref(1, name)">
          #{{ name }}
        </NuxtLink>
      </footer>
    </article>

    <nav v-if="current > 1 || hasNext" class="pagination" :aria-label="title">
      <span>
        <NuxtLink v-if="current > 1" rel="prev" :to="buildHref(current - 1, activeTag)">
          {{ t(locale, "paginationPrev") }}
        </NuxtLink>
      </span>
      <span class="meta">{{ current }}</span>
      <span>
        <NuxtLink v-if="hasNext" rel="next" :to="buildHref(current + 1, activeTag)">
          {{ t(locale, "paginationNext") }}
        </NuxtLink>
      </span>
    </nav>
  </div>
</template>
