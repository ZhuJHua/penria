<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import MediaView from "~/components/admin/MediaView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navMedia")} · ${site.value.title}`,
}));
</script>

<template>
  <MediaView />
</template>
