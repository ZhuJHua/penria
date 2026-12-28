<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import CommentsView from "~/components/admin/CommentsView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "navLetters")} · ${site.value.title}`,
}));
</script>

<template>
  <CommentsView />
</template>
