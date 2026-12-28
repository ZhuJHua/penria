<script setup lang="ts">
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import LoginView from "~/components/admin/LoginView.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "setup",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "authSignIn")} · ${site.value.title}`,
}));
</script>

<template>
  <LoginView />
</template>
