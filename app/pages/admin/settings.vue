<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import SettingsView from "~/components/admin/SettingsView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navSettings")} · ${site.value.title}`,
}));
</script>

<template>
  <SettingsView />
</template>
