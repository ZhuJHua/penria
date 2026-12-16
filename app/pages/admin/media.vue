<script setup lang="ts">
import { t } from "#shared/i18n";
import MediaView from "~/components/admin/MediaView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navMedia")} · ${site.value.title}`,
}));
</script>

<template>
  <MediaView />
</template>
