<script setup lang="ts">
import { t } from "#shared/i18n";
import CommentsView from "~/components/admin/CommentsView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "navLetters")} · ${site.value.title}`,
}));
</script>

<template>
  <CommentsView />
</template>
