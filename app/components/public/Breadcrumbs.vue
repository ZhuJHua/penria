<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import type { CategorySummary } from "#shared/lib/reader-types";

defineProps<{
  locale: Locale;
  items: readonly CategorySummary[];
}>();
</script>

<template>
  <nav class="breadcrumbs meta" :aria-label="t(locale, 'breadcrumbLabel')">
    <NuxtLink to="/categories">{{ t(locale, "navCategories") }}</NuxtLink>
    <template v-for="item in items" :key="item.id">
      <span aria-hidden="true">/</span>
      <NuxtLink :to="`/categories/${encodeURIComponent(item.slug)}`">{{ item.name }}</NuxtLink>
    </template>
  </nav>
</template>
