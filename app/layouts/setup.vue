<script setup lang="ts">
import { computed } from "vue";
import AuthShell from "~/components/admin/AuthShell.vue";
import { ToastViewport } from "~/components/ui";
import { useSyncDocumentPreferences } from "~/composables/useAdminLocale";
import { useAdminShellBootstrap } from "~/composables/useAdminSession";

await useAdminShellBootstrap();
useSyncDocumentPreferences();

const route = useRoute();
const variant = computed<"auth" | "setup">(() =>
  route.path.replace(/\/$/, "") === "/admin/login" ? "auth" : "setup",
);
</script>

<template>
  <AuthShell :variant="variant">
    <slot />
  </AuthShell>
  <ToastViewport />
</template>
