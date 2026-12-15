<script setup lang="ts">
import { Lock } from "lucide-vue-next";
import { formatArchiveMonth, formatMonthDay, t } from "#shared/i18n";
import type { PublicArchivesResponse } from "#shared/lib/public-types";

import ListingError from "~/components/public/ListingError.vue";
import { checkListingError } from "~/utils/listing";

definePageMeta({ layout: "public" });

const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const [, { data, error, refresh }] = await Promise.all([
  ready,
  useAsyncData<PublicArchivesResponse>("public-archives", () =>
    requestFetch<PublicArchivesResponse>("/api/public/archives"),
  ),
]);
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
  <div v-else class="stream">
    <header class="page-head">
      <h1 class="page-title">{{ title }}</h1>
    </header>
    <p v-if="yearGroups.length === 0" class="empty">{{ t(locale, "archiveEmpty") }}</p>
    <section v-for="[ year, months ] in yearGroups" :key="year">
      <h2 class="archive-year">{{ year }}</h2>
      <section v-for="group in months" :key="group.month" class="archive-month">
        <h3>{{ formatArchiveMonth(year, group.month.slice(5), locale) }}</h3>
        <ul class="archive-list">
          <li v-for="post in group.posts" :key="post.slug">
            <NuxtLink :to="`/posts/${encodeURIComponent(post.slug)}`">
              <span
                v-if="post.passwordProtected"
                class="lock-mark"
                :aria-label="t(locale, 'protectedPost')"
                role="img"
              >
                <Lock :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
              </span>
              {{ post.title || t(locale, "untitled") }}
            </NuxtLink>
            <time class="meta" :datetime="post.publishedAt">
              {{ formatMonthDay(post.publishedAt) }}
            </time>
          </li>
        </ul>
      </section>
    </section>
  </div>
</template>
