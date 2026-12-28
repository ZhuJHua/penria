<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { watch } from "vue";
import { t } from "#shared/i18n/admin";
import type { SetupStateResponse } from "#shared/schema";
import SetupWizard from "~/components/admin/SetupWizard.vue";
import { Button, FeedbackNote, Icon } from "~/components/ui";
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
  <div v-else-if="error" class="grid gap-4 content-start">
    <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <Button :disabled="status === 'pending'" @click="refresh()">
        <Icon :icon="RefreshCw" :size="14" />
        <span>{{ t(locale, "retry") }}</span>
      </Button>
    </div>
  </div>
  <p v-else class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
    {{ t(locale, "loading") }}
  </p>
</template>
