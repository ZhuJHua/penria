<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";
import type { TocItem } from "#shared/schema";

defineProps<{
  items: readonly TocItem[];
  locale: Locale;
  activeId?: string;
  inline?: boolean;
}>();
</script>

<template>
  <ol
    :class="[
      'toc-links -ml-1.5 list-none p-0 pl-1.5',
      inline
        ? 'my-0 max-h-[min(45dvh,285px)] space-y-0.5 overflow-y-auto overscroll-contain pt-1 pb-3'
        : 'my-2 space-y-2',
    ]"
  >
    <li
      v-for="item in items"
      :key="item.id"
      :class="item.level === 3 ? 'ml-3' : item.level === 4 ? 'ml-6' : undefined"
    >
      <a
        :href="`#${encodeURIComponent(item.id)}`"
        :aria-current="activeId === item.id ? 'location' : undefined"
        :class="[
          inline
            ? 'flex items-center py-[5px] [@media(pointer:coarse)]:min-h-11'
            : 'inline-flex items-center [@media(pointer:coarse)]:min-h-11',
          'text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline aria-[current]:font-ui-medium aria-[current]:text-ink',
        ]"
      >
        {{ item.text || t(locale, "tocUntitledSection") }}
      </a>
    </li>
  </ol>
</template>
