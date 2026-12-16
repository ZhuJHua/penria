<script setup lang="ts">
import { t } from "#shared/i18n";
import LoginView from "~/components/admin/LoginView.vue";
import { useAdminLocale } from "~/composables/useAdminLocale";

definePageMeta({
  layout: "setup",
});

const { site, locale } = useAdminLocale();
useHead(() => ({
  title: `${t(locale.value, "authSignIn")} · ${site.value.title}`,
}));
</script>

<template>
  <LoginView />
</template>
