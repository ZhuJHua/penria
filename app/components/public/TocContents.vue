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
      'toc-links list-none p-0',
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
          inline ? 'block py-[5px]' : 'inline-block',
          'text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink hover:no-underline aria-[current]:font-ui-medium aria-[current]:text-ink',
        ]"
      >
        {{ item.text || t(locale, "tocUntitledSection") }}
      </a>
    </li>
  </ol>
</template>
