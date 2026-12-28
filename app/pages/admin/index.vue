<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import ArticlesView from "~/components/admin/ArticlesView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navArticles")} · ${site.value.title}`,
}));
</script>

<template>
  <ArticlesView />
</template>
