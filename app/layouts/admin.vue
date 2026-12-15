<script setup lang="ts">
import "~/assets/css/desk.css";
import { computed } from "vue";
import AdminShell from "~/components/admin/AdminShell.vue";
import { ToastViewport } from "~/components/ui";
import { useSyncDocumentPreferences } from "~/composables/useAdminLocale";
import { useAdminSession, useAdminShellBootstrap } from "~/composables/useAdminSession";

const route = useRoute();
const isEditorRoute = computed(() => /^\/admin\/(posts|pages)\/[^/]+\/?$/i.test(route.path));

useSyncDocumentPreferences();

const { signOut } = useAdminSession();
await useAdminShellBootstrap({ editorPreview: isEditorRoute });
</script>

<template>
  <AdminShell :uncontained="isEditorRoute" @sign-out="signOut">
    <slot />
  </AdminShell>
  <ToastViewport />
</template>
