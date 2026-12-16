<script setup lang="ts">
import { t } from "#shared/i18n";
import type { SetupStateResponse } from "#shared/schema";
import SetupWizard from "~/components/admin/SetupWizard.vue";
import { FeedbackNote } from "~/components/ui";
import { useSiteState } from "~/composables/useSiteState";

definePageMeta({
  layout: "setup",
});

const { site, locale } = useSiteState();
useHead(() => ({
  title: `${t(locale.value, "setupHeading")} · ${site.value.title}`,
}));

const requestFetch = useRequestFetch();
const { data: setupState, error } = await useAsyncData<SetupStateResponse>(
  "penria:setup:state",
  () => requestFetch<SetupStateResponse>("/api/setup/state"),
);

if (setupState.value && !setupState.value.setupRequired) {
  await navigateTo("/admin", { replace: true });
}
</script>

<template>
  <SetupWizard v-if="setupState?.setupRequired" :initial-state="setupState" />
  <FeedbackNote v-else-if="error" tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
  <p v-else class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
    {{ t(locale, "loading") }}
  </p>
</template>
