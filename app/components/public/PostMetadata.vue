<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import type { PublicPostSummary } from "#shared/contracts";
import { formatIsoDate, type Locale, tf } from "#shared/i18n";

const props = defineProps<{
  post: Pick<PublicPostSummary, "publishedAt" | "readingTimeMinutes" | "tags" | "category">;
  locale: Locale;
  showCategory?: boolean;
  linkableTagIds?: readonly string[] | null;
}>();

const { prefetchLink } = usePublicPrefetch();
const linkableSet = computed(() => (props.linkableTagIds ? new Set(props.linkableTagIds) : null));
</script>

<template>
  <div
    class="flex flex-wrap items-baseline gap-x-2 gap-y-[1px] font-sans font-ui-regular text-[12.5px] leading-[1.65] tracking-normal text-metadata tabular-nums [overflow-wrap:anywhere] md:text-[13px]"
    :lang="locale"
  >
    <time v-if="post.publishedAt" :datetime="post.publishedAt">
      {{ formatIsoDate(post.publishedAt) }}
    </time>
    <span v-if="post.publishedAt" aria-hidden="true">·</span>
    <span>{{
      tf(locale, "readingMinutes", { minutes: Math.max(1, post.readingTimeMinutes) })
    }}</span>
    <template v-if="showCategory && post.category">
      <span aria-hidden="true">·</span>
      <NuxtLink
        v-foresight="prefetchLink(`/categories/${encodeURIComponent(post.category.slug)}`, 4)"
        class="no-underline hover:underline"
        :to="`/categories/${encodeURIComponent(post.category.slug)}`"
      >
        {{ post.category.name }}
      </NuxtLink>
    </template>
    <template v-if="post.tags.length > 0">
      <span aria-hidden="true">·</span>
      <span class="flex min-w-0 flex-wrap gap-x-2 gap-y-0">
        <template v-for="tag in post.tags" :key="tag.id">
          <span v-if="linkableSet && !linkableSet.has(tag.id)" class="[overflow-wrap:anywhere]">
            #{{ tag.name }}
          </span>
          <NuxtLink
            v-else
            v-foresight="prefetchLink(`/tags/${encodeURIComponent(tag.slug)}`, 4)"
            class="no-underline [overflow-wrap:anywhere] hover:underline"
            :to="`/tags/${encodeURIComponent(tag.slug)}`"
          >
            #{{ tag.name }}
          </NuxtLink>
        </template>
      </span>
    </template>
  </div>
</template>
