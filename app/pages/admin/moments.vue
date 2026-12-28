<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import MomentsView from "~/components/admin/MomentsView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navMoments")} · ${site.value.title}`,
}));
</script>

<template>
  <MomentsView />
</template>
