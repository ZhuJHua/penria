<script setup lang="ts">
import { computed } from "vue";
import AdminShell from "~/components/admin/AdminShell.vue";
import { ToastViewport } from "~/components/ui";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSystemThemeSync } from "~/composables/useSystemThemeSync";
import { SITE_MINIMAL_ONCE_KEY, useSiteStore } from "~/stores/site";
import { signOutAdmin } from "~/utils/auth-client";

const route = useRoute();
const isEditorRoute = computed(() => /^\/admin\/(posts|pages)\/[^/]+\/?$/i.test(route.path));

const siteStore = useSiteStore();
useSiteHead({ mode: "admin", editorPreview: isEditorRoute });
useSystemThemeSync();

await callOnce(SITE_MINIMAL_ONCE_KEY, () => siteStore.fetchSite(false));
</script>

<template>
  <AdminShell :uncontained="isEditorRoute" @sign-out="signOutAdmin">
    <slot />
  </AdminShell>
  <ToastViewport />
</template>
