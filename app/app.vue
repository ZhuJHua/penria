<script setup lang="ts">
import { setLucideProps } from "@lucide/vue";
import { ICON_STROKE_WIDTH } from "~/components/ui/field-utils";

setLucideProps({ strokeWidth: ICON_STROKE_WIDTH });
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
