<script setup lang="ts">
import { t } from "#shared/i18n";
import CommentsView from "~/components/admin/CommentsView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "admin",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "navLetters")} · ${site.value.title}`,
}));
</script>

<template>
  <CommentsView />
</template>
