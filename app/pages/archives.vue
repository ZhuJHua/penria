<script setup lang="ts">
import { Lock } from "@lucide/vue";
import { Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import type { PublicArchivesResponse } from "#shared/contracts";
import { formatArchiveMonth, formatMonthDay, t } from "#shared/i18n";
import ListingError from "~/components/public/ListingError.vue";
import { useSiteStore } from "~/stores/site";
import { checkListingError } from "~/utils/listing";
import { archivesRequest } from "~/utils/public-request";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const { locale } = storeToRefs(useSiteStore());
const publicFetch = usePublicFetch();

const { data, error, refresh } = await useAsyncData<PublicArchivesResponse>(
  archivesRequest.key,
  () => publicFetch(archivesRequest),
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
      <Heading :level="1">
        {{ title }}
      </Heading>
    </header>
    <p v-if="yearGroups.length === 0" class="py-5 text-metadata">{{ t(locale, "archiveEmpty") }}</p>
    <div v-else class="space-y-10">
      <section v-for="[ year, months ] in yearGroups" :key="year">
        <Heading
          :level="2"
          size="lg"
          class="text-heading-lg border-b border-hairline pb-[9px] transition-[border-color] duration-theme ease-out"
        >
          {{ year }}
        </Heading>
        <section
          v-for="(group, index) in months"
          :key="group.month"
          :class="[
            'grid grid-cols-1 gap-1.5 py-5 transition-[border-color] duration-theme ease-out md:grid-cols-[94px_minmax(0,1fr)] md:gap-x-4 md:gap-y-0',
            index > 0 && 'border-t border-hairline',
          ]"
        >
          <h3 class="font-sans font-ui-medium text-body leading-[1.6]">
            {{ formatArchiveMonth(year, group.month.slice(5), locale) }}
          </h3>
          <ul class="m-0 grid list-none gap-3 p-0">
            <li
              v-for="post in group.posts"
              :key="post.slug"
              class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2"
            >
              <NuxtLink
                class="w-fit font-serif font-reading-semibold text-heading-sm leading-[1.45] [overflow-wrap:anywhere] transition-opacity duration-fast active:opacity-65"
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
              <time class="type-meta" :datetime="post.publishedAt">
                {{ formatMonthDay(post.publishedAt) }}
              </time>
            </li>
          </ul>
        </section>
      </section>
    </div>
  </div>
</template>
