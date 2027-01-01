<script setup lang="ts">
import { setLucideProps } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { ConfigProvider, TooltipProvider } from "reka-ui";
import { useId } from "vue";
import { ICON_STROKE_WIDTH } from "~/components/ui/field-utils";
import ToastViewport from "~/components/ui/ToastViewport.vue";
import { useSiteStore } from "~/stores/site";

setLucideProps({ strokeWidth: ICON_STROKE_WIDTH });

const useIdFn = () => useId();
const { locale } = storeToRefs(useSiteStore());
</script>

<template>
  <ConfigProvider :use-id="useIdFn" :locale="locale" dir="ltr" :scroll-body="false">
    <TooltipProvider :delay-duration="350" :skip-delay-duration="300">
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <ToastViewport />
    </TooltipProvider>
  </ConfigProvider>
</template>
