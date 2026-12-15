<script setup lang="ts">
import { t } from "#shared/i18n";
import { useEditorLocale } from "~/components/editor/editor-helpers";
import PageEditorWorkspace from "~/components/editor/PageEditorWorkspace.vue";

definePageMeta({
  layout: "admin",
});

const locale = useEditorLocale();

useHead(() => ({
  title: t(locale.value, "newPage"),
}));
</script>

<template>
  <PageEditorWorkspace />
</template>
