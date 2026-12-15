<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import type { TocItem } from "#shared/schema";

defineProps<{
  items: readonly TocItem[];
  locale: Locale;
  activeId?: string;
}>();
</script>

<template>
  <ol class="toc-links">
    <li v-for="item in items" :key="item.id" :class="`level-${item.level}`">
      <a
        :href="`#${encodeURIComponent(item.id)}`"
        :aria-current="activeId === item.id ? 'location' : undefined"
      >
        {{ item.text || t(locale, "tocUntitledSection") }}
      </a>
    </li>
  </ol>
</template>
