<script setup lang="ts">
import { computed } from "vue";
import AdminShell from "~/components/admin/AdminShell.vue";
import { ToastViewport } from "~/components/ui";
import { useAdminSession } from "~/composables/useAdminSession";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSiteData, useSystemThemeSync } from "~/composables/useSiteState";

const route = useRoute();
const isEditorRoute = computed(() => /^\/admin\/(posts|pages)\/[^/]+\/?$/i.test(route.path));

useSiteHead({ mode: "admin", editorPreview: isEditorRoute });
useSystemThemeSync();

const { signOut } = useAdminSession();
await useSiteData({ nav: false }).ready;
</script>

<template>
  <AdminShell :uncontained="isEditorRoute" @sign-out="signOut">
    <slot />
  </AdminShell>
  <ToastViewport />
</template>
