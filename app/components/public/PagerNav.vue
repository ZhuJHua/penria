<script setup lang="ts">
import { PagerLabel } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";

defineProps<{
  locale: Locale;
  label: string;
  status: string | number;
  prev?: string;
  next?: string;
}>();

const linkClass =
  "inline-flex min-h-touch items-center justify-center font-sans font-ui-medium text-control leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-fast ease-ink hover:text-ink hover:no-underline md:min-h-quiet";
</script>

<template>
  <nav
    class="mt-6 flex items-center justify-between gap-4 border-t border-hairline pt-4"
    :aria-label="label"
  >
    <span>
      <NuxtLink v-if="prev" :class="linkClass" rel="prev" :to="prev">
        <PagerLabel direction="prev">{{ t(locale, "paginationPrev") }}</PagerLabel>
      </NuxtLink>
    </span>
    <span class="type-meta">{{ status }}</span>
    <span>
      <NuxtLink v-if="next" :class="linkClass" rel="next" :to="next">
        <PagerLabel direction="next">{{ t(locale, "paginationNext") }}</PagerLabel>
      </NuxtLink>
    </span>
  </nav>
</template>
