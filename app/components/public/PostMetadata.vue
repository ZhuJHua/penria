<script setup lang="ts">
import { formatIsoDate, type Locale, tf } from "#shared/i18n";
import type { PublicPostSummary } from "#shared/lib/reader-types";

const props = defineProps<{
  post: Pick<PublicPostSummary, "publishedAt" | "readingTimeMinutes" | "tags" | "category">;
  locale: Locale;
  showCategory?: boolean;
  linkableTagIds?: readonly string[] | null;
}>();

const linkableSet = computed(() => (props.linkableTagIds ? new Set(props.linkableTagIds) : null));
</script>

<template>
  <div class="entry-meta" :lang="locale">
    <time v-if="post.publishedAt" :datetime="post.publishedAt">
      {{ formatIsoDate(post.publishedAt) }}
    </time>
    <span>{{
      tf(locale, "readingMinutes", { minutes: Math.max(1, post.readingTimeMinutes) })
    }}</span>
    <NuxtLink
      v-if="showCategory && post.category"
      :to="`/categories/${encodeURIComponent(post.category.slug)}`"
    >
      {{ post.category.name }}
    </NuxtLink>
    <span v-if="post.tags.length > 0" class="meta-tags">
      <template v-for="tag in post.tags" :key="tag.id">
        <span v-if="linkableSet && !linkableSet.has(tag.id)" class="meta-tag">#{{ tag.name }}</span>
        <NuxtLink v-else class="meta-tag" :to="`/tags/${encodeURIComponent(tag.slug)}`">
          #{{ tag.name }}
        </NuxtLink>
      </template>
    </span>
  </div>
</template>
