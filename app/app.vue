<script setup lang="ts">
import { UiProvider } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import ToastHost from "~/components/app/ToastHost.vue";
import { useSiteStore } from "~/stores/site";
import { afterPageTransition } from "~/utils/page-transition";
import { uiLabels } from "~/utils/ui-labels";

const { locale } = storeToRefs(useSiteStore());

const labels = computed(() => uiLabels(locale.value));
</script>

<template>
  <UiProvider :locale="locale" :labels="labels" :schedule-measure="afterPageTransition">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <ToastHost />
  </UiProvider>
</template>
