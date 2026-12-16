<script setup lang="ts">
import { t } from "#shared/i18n";
import LoginView from "~/components/admin/LoginView.vue";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "setup",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "authSignIn")} · ${site.value.title}`,
}));
</script>

<template>
  <LoginView />
</template>
