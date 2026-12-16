<script setup lang="ts">
import { computed } from "vue";
import AuthShell from "~/components/admin/AuthShell.vue";
import { ToastViewport } from "~/components/ui";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSiteData, useSystemThemeSync } from "~/composables/useSiteState";

useSiteHead({ mode: "admin" });
useSystemThemeSync();

const route = useRoute();
const variant = computed<"auth" | "setup">(() =>
  route.path.toLowerCase().replace(/\/$/, "") === "/admin/login" ? "auth" : "setup",
);
await useSiteData({ nav: false }).ready;
</script>

<template>
  <AuthShell :variant="variant">
    <slot />
  </AuthShell>
  <ToastViewport />
</template>
