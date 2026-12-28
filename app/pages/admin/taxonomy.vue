<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import TaxonomyView from "~/components/admin/TaxonomyView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navTaxonomy")} · ${site.value.title}`,
}));
</script>

<template>
  <TaxonomyView />
</template>
