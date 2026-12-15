<script setup lang="ts">
import { t } from "#shared/i18n";
import MediaView from "~/components/admin/MediaView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navMedia")} · ${site.value.title}`,
}));
</script>

<template>
  <MediaView />
</template>
