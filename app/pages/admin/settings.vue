<script setup lang="ts">
import { t } from "#shared/i18n";
import SettingsView from "~/components/admin/SettingsView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navSettings")} · ${site.value.title}`,
}));
</script>

<template>
  <SettingsView />
</template>
