<script setup lang="ts">
import { t } from "#shared/i18n";
import MomentsView from "~/components/admin/MomentsView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navMoments")} · ${site.value.title}`,
}));
</script>

<template>
  <MomentsView />
</template>
