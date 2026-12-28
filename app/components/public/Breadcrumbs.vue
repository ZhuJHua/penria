<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import type { CategorySummary } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n";

defineProps<{
  locale: Locale;
  items: readonly CategorySummary[];
}>();

const { prefetchLink } = usePublicPrefetch();
</script>

<template>
  <nav
    class="mb-3 flex flex-wrap gap-x-2 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
    :aria-label="t(locale, 'breadcrumbLabel')"
  >
    <NuxtLink
      v-foresight="prefetchLink('/', 4)"
      class="no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
      to="/"
    >
      {{ t(locale, "navArticles") }}
    </NuxtLink>
    <template v-for="item in items" :key="item.id">
      <span aria-hidden="true">/</span>
      <NuxtLink
        v-foresight="prefetchLink(`/categories/${encodeURIComponent(item.slug)}`, 4)"
        class="no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
        :to="`/categories/${encodeURIComponent(item.slug)}`"
      >
        {{ item.name }}
      </NuxtLink>
    </template>
  </nav>
</template>
