<script setup lang="ts">
import { PagerLabel } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";
import LinkButton from "~/components/app/LinkButton.vue";

defineProps<{
  locale: Locale;
  label: string;
  status: string | number;
  prev?: string;
  next?: string;
}>();
</script>

<template>
  <nav
    class="mt-6 flex items-center justify-between gap-4 border-t border-hairline pt-4"
    :aria-label="label"
  >
    <span>
      <LinkButton
        v-if="prev"
        variant="quiet"
        class="hover:not-disabled:no-underline"
        rel="prev"
        :href="prev"
      >
        <PagerLabel direction="prev">{{ t(locale, "paginationPrev") }}</PagerLabel>
      </LinkButton>
    </span>
    <span class="type-meta">{{ status }}</span>
    <span>
      <LinkButton
        v-if="next"
        variant="quiet"
        class="hover:not-disabled:no-underline"
        rel="next"
        :href="next"
      >
        <PagerLabel direction="next">{{ t(locale, "paginationNext") }}</PagerLabel>
      </LinkButton>
    </span>
  </nav>
</template>
