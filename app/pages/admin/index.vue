<script setup lang="ts">
import { t } from "#shared/i18n";
import ArticlesView from "~/components/admin/ArticlesView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navArticles")} · ${site.value.title}`,
}));
</script>

<template>
  <ArticlesView />
</template>
