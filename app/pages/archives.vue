<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { Lock } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { PublicArchivesResponse } from "#shared/contracts";
import { formatArchiveMonth, formatMonthDay, t } from "#shared/i18n";
import ListingError from "~/components/public/ListingError.vue";
import { useSiteStore } from "~/stores/site";
import { checkListingError } from "~/utils/listing";
import { morphingPostSlug } from "~/utils/post-morph";

definePageMeta({ layout: "public", publicRail: "sidebar", viewTransition: true });

const { locale } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();
const requestFetch = useRequestFetch();

const { data, error, refresh } = await useAsyncData<PublicArchivesResponse>(
  "public-archives",
  () => requestFetch<PublicArchivesResponse>("/api/public/archives"),
  {
    getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
  },
);
checkListingError(error.value);

const yearGroups = computed(() => {
  const byYear = new Map<string, PublicArchivesResponse["groups"]>();
  for (const group of data.value?.groups ?? []) {
    const year = group.month.slice(0, 4);
    const list = byYear.get(year);
    if (list) list.push(group);
    else byYear.set(year, [group]);
  }
  return [...byYear.entries()];
});

const title = computed(() => t(locale.value, "archiveTitle"));
usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <div v-else class="min-w-0">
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
    </header>
    <p v-if="yearGroups.length === 0" class="py-5 text-metadata">{{ t(locale, "archiveEmpty") }}</p>
    <div v-else class="space-y-10">
      <section v-for="[ year, months ] in yearGroups" :key="year">
        <h2
          class="border-b border-hairline pb-[9px] font-serif font-reading-semibold text-[30px] leading-[1.35] transition-[border-color] duration-180 ease-out"
        >
          {{ year }}
        </h2>
        <section
          v-for="(group, index) in months"
          :key="group.month"
          :class="[
            'grid grid-cols-1 gap-1.5 py-5 transition-[border-color] duration-180 ease-out md:grid-cols-[94px_minmax(0,1fr)] md:gap-x-4 md:gap-y-0',
            index > 0 && 'border-t border-hairline',
          ]"
        >
          <h3 class="font-sans font-ui-medium text-[16px] leading-[1.6]">
            {{ formatArchiveMonth(year, group.month.slice(5), locale) }}
          </h3>
          <ul class="m-0 grid list-none gap-3 p-0">
            <li
              v-for="post in group.posts"
              :key="post.slug"
              class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2"
            >
              <NuxtLink
                v-foresight="prefetchLink(`/posts/${encodeURIComponent(post.slug)}`, 4)"
                class="w-fit font-serif font-reading-semibold text-[19px] leading-[1.45] [overflow-wrap:anywhere]"
                :class="morphingPostSlug === post.slug && 'vt-post-title'"
                :to="`/posts/${encodeURIComponent(post.slug)}`"
              >
                <span
                  v-if="post.passwordProtected"
                  class="mr-2 inline-flex align-baseline text-metadata"
                  :aria-label="t(locale, 'protectedPost')"
                  role="img"
                >
                  <Lock :size="16" class="size-4 shrink-0" aria-hidden="true" />
                </span>
                <span class="ink-link">{{ post.title || t(locale, "untitled") }}</span>
              </NuxtLink>
              <time
                class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
                :datetime="post.publishedAt"
              >
                {{ formatMonthDay(post.publishedAt) }}
              </time>
            </li>
          </ul>
        </section>
      </section>
    </div>
  </div>
</template>
