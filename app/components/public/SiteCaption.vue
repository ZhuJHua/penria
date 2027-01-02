<script setup lang="ts">
import { detectTextLang, type Locale } from "#shared/i18n";
import type { PublicSiteSummary } from "#shared/lib/site";

const props = defineProps<{
  site: Pick<PublicSiteSummary, "caption">;
  locale: Locale;
}>();

const caption = computed(() => props.site.caption.trim());
const quoteLang = computed(() =>
  caption.value ? detectTextLang(caption.value, props.locale) : undefined,
);
</script>

<template>
  <div
    v-if="caption"
    class="mb-5 border-l border-hairline pl-3.5 [overflow-wrap:anywhere] md:mb-8 md:pl-[17px] lg:mb-0 lg:border-0 lg:pl-0"
  >
    <blockquote
      :lang="quoteLang"
      :class="[
        'font-serif font-reading-light text-body leading-[1.6] text-secondary md:text-heading-sm md:leading-[1.65]',
        quoteLang === 'en' && 'italic',
      ]"
    >
      <span class="block">{{ caption }}</span>
    </blockquote>
  </div>
</template>
