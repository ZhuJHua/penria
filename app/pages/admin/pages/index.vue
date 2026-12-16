<script setup lang="ts">
import { t } from "#shared/i18n";
import PagesView from "~/components/admin/PagesView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navPages")} · ${site.value.title}`,
}));
</script>

<template>
  <PagesView />
</template>
