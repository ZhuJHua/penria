<script setup lang="ts">
import { storeToRefs } from "pinia";
import PublicFrame from "~/components/public/PublicFrame.vue";
import { useSiteHead } from "~/composables/useSiteHead";
import { SITE_ONCE_KEY, useSiteStore } from "~/stores/site";
import { setSsrResponseHeaders } from "~/utils/ssr";

const siteStore = useSiteStore();
siteStore.ensureReferenceTime();
const { navigation } = storeToRefs(siteStore);
useSiteHead({ mode: "public" });
await callOnce(SITE_ONCE_KEY, () => siteStore.fetchSite(true));

if (navigation.value.admin) {
  setSsrResponseHeaders({ "Cache-Control": "private, no-store" });
}
</script>

<template>
  <PublicFrame>
    <slot />
  </PublicFrame>
</template>
