<script setup lang="ts">
import { Globe } from "lucide-vue-next";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useAdminLocale } from "~/composables/useAdminLocale";
import Icon from "./Icon.vue";

const { locale, toggleLocale } = useAdminLocale();

const isZh = computed(() => locale.value === "zh-CN");
const ariaLabel = computed(() =>
  isZh.value ? t(locale.value, "switchToEnglish") : t(locale.value, "switchToChinese"),
);
</script>

<template>
  <button
    type="button"
    class="quiet language-choices"
    :aria-label="ariaLabel"
    :title="ariaLabel"
    @click="toggleLocale"
  >
    <span lang="zh-CN" :class="['od-row', isZh && 'current']" style="--od-gap: 4px;">
      <Icon :icon="Globe" :size="15" />
      {{ t(locale, "localeShortZh") }}
    </span>
    <span class="divider" aria-hidden="true">/</span>
    <span lang="en" :class="[!isZh && 'current']">
      {{ t(locale, "localeShortEn") }}
    </span>
  </button>
</template>
