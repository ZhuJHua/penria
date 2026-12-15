<script setup lang="ts">
import { t } from "#shared/i18n";
import PagesView from "~/components/admin/PagesView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navPages")} · ${site.value.title}`,
}));
</script>

<template>
  <PagesView />
</template>
