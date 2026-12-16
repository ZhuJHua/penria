<script setup lang="ts">
import { t } from "#shared/i18n";
import TaxonomyView from "~/components/admin/TaxonomyView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navTaxonomy")} · ${site.value.title}`,
}));
</script>

<template>
  <TaxonomyView />
</template>
