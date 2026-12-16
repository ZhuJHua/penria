<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import type { CategorySummary } from "#shared/lib/reader-types";

defineProps<{
  locale: Locale;
  items: readonly CategorySummary[];
}>();
</script>

<template>
  <nav
    class="mb-3 flex flex-wrap gap-x-2 gap-y-1 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
    :aria-label="t(locale, 'breadcrumbLabel')"
  >
    <NuxtLink
      class="no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
      to="/categories"
    >
      {{ t(locale, "navCategories") }}
    </NuxtLink>
    <template v-for="item in items" :key="item.id">
      <span aria-hidden="true">/</span>
      <NuxtLink
        class="no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
        :to="`/categories/${encodeURIComponent(item.slug)}`"
      >
        {{ item.name }}
      </NuxtLink>
    </template>
  </nav>
</template>
