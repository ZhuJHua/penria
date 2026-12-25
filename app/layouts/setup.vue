<script setup lang="ts">
import { computed } from "vue";
import AuthShell from "~/components/admin/AuthShell.vue";
import { ToastViewport } from "~/components/ui";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSystemThemeSync } from "~/composables/useSystemThemeSync";
import { SITE_MINIMAL_ONCE_KEY, useSiteStore } from "~/stores/site";

const siteStore = useSiteStore();
useSiteHead({ mode: "admin" });
useSystemThemeSync();

const route = useRoute();
const variant = computed<"auth" | "setup">(() =>
  route.path.toLowerCase().replace(/\/$/, "") === "/admin/login" ? "auth" : "setup",
);
await callOnce(SITE_MINIMAL_ONCE_KEY, () => siteStore.fetchSite(false));
</script>

<template>
  <AuthShell :variant="variant">
    <slot />
  </AuthShell>
  <ToastViewport />
</template>
