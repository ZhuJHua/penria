<script setup lang="ts">
import { t } from "#shared/i18n";
import MomentsView from "~/components/admin/MomentsView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navMoments")} · ${site.value.title}`,
}));
</script>

<template>
  <MomentsView />
</template>
