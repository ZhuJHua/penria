<script setup lang="ts">
import PublicFrame from "~/components/public/PublicFrame.vue";
import { useSiteHead } from "~/composables/useSiteHead";
import { setSsrResponseHeaders, useSiteData } from "~/composables/useSiteState";

useSiteHead({ mode: "public" });
const { ready, navigation } = useSiteData({ nav: true });
await ready;

if (navigation.value.admin) {
  setSsrResponseHeaders({ "Cache-Control": "private, no-store" });
}
</script>

<template>
  <PublicFrame>
    <slot />
  </PublicFrame>
</template>
