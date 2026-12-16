<script setup lang="ts">
import { t } from "#shared/i18n";

definePageMeta({ layout: "public" });

const { ready, site, locale } = usePublicSite();
await ready;

const title = computed(() => t(locale.value, "aboutTitle"));
usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <div class="mx-auto grid min-w-0 max-w-[var(--stream)] content-start gap-8">
    <h1
      :class="[
        'font-serif font-reading-semibold leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]',
        locale === 'en'
          ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
          : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
      ]"
    >
      {{ title }}
    </h1>
    <h2
      v-if="site.author"
      class="font-serif font-reading-semibold text-[26px] leading-[1.4] [overflow-wrap:anywhere]"
    >
      {{ site.author }}
    </h2>
    <p class="penria-prose whitespace-pre-line">
      {{ site.about.trim() || t(locale, "aboutDefaultLead") }}
    </p>
    <div>
      <NuxtLink
        class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline"
        to="/rss"
      >
        {{ t(locale, "subscribeRss") }}
      </NuxtLink>
    </div>
  </div>
</template>
