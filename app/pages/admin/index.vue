<script setup lang="ts">
import { t } from "#shared/i18n";
import ArticlesView from "~/components/admin/ArticlesView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navArticles")} · ${site.value.title}`,
}));
</script>

<template>
  <ArticlesView />
</template>
