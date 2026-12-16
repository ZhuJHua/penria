<script setup lang="ts">
import { t } from "#shared/i18n";
import type { PublicCategoriesResponse } from "#shared/lib/public-types";
import BookmarkDirectory from "~/components/public/BookmarkDirectory.vue";
import ListingError from "~/components/public/ListingError.vue";
import PostStream from "~/components/public/PostStream.vue";
import { checkListingError } from "~/utils/listing";

definePageMeta({ layout: "public" });

const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const [, { data, error, refresh }] = await Promise.all([
  ready,
  useAsyncData<PublicCategoriesResponse>("public-categories", () =>
    requestFetch<PublicCategoriesResponse>("/api/public/categories"),
  ),
]);
checkListingError(error.value);

const taxonomy = computed(
  () => data.value?.taxonomy ?? { categories: [], categoryTree: [], tags: [] },
);
const posts = computed(() => data.value?.posts ?? []);
const title = computed(() => t(locale.value, "taxonomyTitle"));

usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <ListingError v-if="error" :locale="locale" @retry="refresh()" />
  <div v-else class="mx-auto min-w-0 max-w-[var(--stream)]">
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
    <BookmarkDirectory
      v-if="taxonomy.categoryTree.length > 0 || taxonomy.tags.length > 0"
      :locale="locale"
      :category-tree="taxonomy.categoryTree"
      :tags="taxonomy.tags"
    />
    <h2
      class="mb-6 font-serif font-reading-semibold text-[26px] leading-[1.4] [overflow-wrap:anywhere] md:mb-7"
    >
      {{ t(locale, "allArticles") }}
    </h2>
    <PostStream :posts="posts" :locale="locale" />
  </div>
</template>
