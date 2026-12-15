<script setup lang="ts">
import { t } from "#shared/i18n";
import TaxonomyView from "~/components/admin/TaxonomyView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navTaxonomy")} · ${site.value.title}`,
}));
</script>

<template>
  <TaxonomyView />
</template>
