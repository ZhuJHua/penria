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
  <div v-else class="stream">
    <header class="page-head">
      <h1 class="page-title">{{ title }}</h1>
    </header>
    <BookmarkDirectory
      v-if="taxonomy.categoryTree.length > 0 || taxonomy.tags.length > 0"
      :locale="locale"
      :category-tree="taxonomy.categoryTree"
      :tags="taxonomy.tags"
    />
    <h2 class="section-title">{{ t(locale, "allArticles") }}</h2>
    <PostStream :posts="posts" :locale="locale" />
  </div>
</template>
