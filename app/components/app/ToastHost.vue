<script setup lang="ts">
import { ToastViewport } from "@penria/ui";
import { storeToRefs } from "pinia";
import { useToastStore } from "~/stores/toast";

const { toastItem, toastOpen } = storeToRefs(useToastStore());
</script>

<template>
  <ToastViewport v-model:open="toastOpen" :item="toastItem" />
</template>
