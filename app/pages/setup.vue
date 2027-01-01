<script setup lang="ts">
import { storeToRefs } from "pinia";
import { watch } from "vue";
import { t } from "#shared/i18n/admin";
import type { SetupStateResponse } from "#shared/schema";
import LoadError from "~/components/admin/LoadError.vue";
import SetupWizard from "~/components/admin/SetupWizard.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({
  layout: "setup",
});

const { site, locale } = storeToRefs(useSiteStore());
useHead(() => ({
  title: `${t(locale.value, "setupHeading")} · ${site.value.title}`,
}));

const requestFetch = useRequestFetch();
const {
  data: setupState,
  error,
  status,
  refresh,
} = await useAsyncData<SetupStateResponse>("penria:setup:state", () =>
  requestFetch<SetupStateResponse>("/api/setup/state"),
);

if (setupState.value && !setupState.value.setupRequired) {
  await navigateTo("/admin", { replace: true, external: true });
}

watch(setupState, (next) => {
  if (next && !next.setupRequired) {
    void navigateTo("/admin", { replace: true, external: true });
  }
});
</script>

<template>
  <SetupWizard v-if="setupState?.setupRequired" :initial-state="setupState" />
  <LoadError v-else-if="error" :disabled="status === 'pending'" @retry="refresh()" />
  <p v-else class="type-meta">
    {{ t(locale, "loading") }}
  </p>
</template>
