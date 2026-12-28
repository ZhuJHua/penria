<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import PageEditorWorkspace from "~/components/editor/PageEditorWorkspace.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "admin",
});

const { locale } = storeToRefs(useSiteStore());

useHead(() => ({
  title: t(locale.value, "newPage"),
}));
</script>

<template>
  <PageEditorWorkspace />
</template>
