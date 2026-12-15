<script setup lang="ts">
import { THEME_BOOT_SCRIPT } from "#shared/lib/theme";

useHead({
  title: "Penria",
  script: [{ innerHTML: THEME_BOOT_SCRIPT }],
});
</script>

<template>
  <main class="shell">
    <h1>Penria</h1>
  </main>
</template>
