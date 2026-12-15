<script setup lang="ts">
import { THEME_BOOT_SCRIPT } from "#shared/lib/theme";

useHead({
  meta: [
    { key: "charset", charset: "utf-8" },
    {
      key: "viewport",
      name: "viewport",
      content: "width=device-width, initial-scale=1, viewport-fit=cover",
    },
  ],
  script: [{ key: "penria-theme-boot", innerHTML: THEME_BOOT_SCRIPT }],
});
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
