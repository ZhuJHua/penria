<script setup lang="ts">
import { t } from "#shared/i18n";
import SettingsView from "~/components/admin/SettingsView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navSettings")} · ${site.value.title}`,
}));
</script>

<template>
  <SettingsView />
</template>
