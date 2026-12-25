<script setup lang="ts">
import type { ClassValue } from "clsx";
import { Globe } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { buttonVariants } from "./Button.vue";
import Icon from "./Icon.vue";
import { cn } from "./utils";

const props = defineProps<{
  class?: ClassValue;
}>();

const siteStore = useSiteStore();
const { locale } = storeToRefs(siteStore);
const { toggleLocale } = siteStore;

const isZh = computed(() => locale.value === "zh-CN");
const ariaLabel = computed(() =>
  isZh.value ? t(locale.value, "switchToEnglish") : t(locale.value, "switchToChinese"),
);
</script>

<template>
  <button
    type="button"
    :class="
      cn(
        buttonVariants({ variant: 'quiet' }),
        'min-h-10 md:min-h-[34px] hover:not-disabled:no-underline motion-safe:active:not-disabled:scale-[0.985]',
        props.class,
      )
    "
    :aria-label="ariaLabel"
    :title="ariaLabel"
    @click="toggleLocale"
  >
    <span
      lang="zh-CN"
      :class="cn('inline-flex items-center gap-1 min-w-0', isZh && 'text-ink font-ui-semibold')"
    >
      <Icon :icon="Globe" :size="15" />
      {{ t(locale, "localeShortZh") }}
    </span>
    <span class="text-metadata px-0.5" aria-hidden="true">/</span>
    <span lang="en" :class="cn(!isZh && 'text-ink font-ui-semibold')">
      {{ t(locale, "localeShortEn") }}
    </span>
  </button>
</template>
