<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import PagesView from "~/components/admin/PagesView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navPages")} · ${site.value.title}`,
}));
</script>

<template>
  <PagesView />
</template>
