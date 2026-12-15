<script setup lang="ts">
import { t } from "#shared/i18n";

definePageMeta({ layout: "public" });

const { ready, site, locale } = usePublicSite();
await ready;

const title = computed(() => t(locale.value, "aboutTitle"));
usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <div class="stream form-groups">
    <h1 class="page-title">{{ title }}</h1>
    <h2 v-if="site.author" class="section-title">{{ site.author }}</h2>
    <p class="penria-prose bio">{{ site.about.trim() || t(locale, "aboutDefaultLead") }}</p>
    <div>
      <NuxtLink class="quiet" to="/rss">{{ t(locale, "subscribeRss") }}</NuxtLink>
    </div>
  </div>
</template>
