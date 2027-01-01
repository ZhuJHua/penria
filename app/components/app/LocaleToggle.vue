<script setup lang="ts">
import { Globe } from "@lucide/vue";
import { Button, Icon, Tooltip } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";

defineOptions({ inheritAttrs: false });

const siteStore = useSiteStore();
const { locale } = storeToRefs(siteStore);
const { toggleLocale } = siteStore;

const isZh = computed(() => locale.value === "zh-CN");
const ariaLabel = computed(() =>
  isZh.value ? t(locale.value, "switchToEnglish") : t(locale.value, "switchToChinese"),
);
</script>

<template>
  <Tooltip :content="ariaLabel" decorative>
    <Button
      v-bind="$attrs"
      variant="quiet"
      :class="[
        'min-h-10 md:min-h-quiet hover:not-disabled:no-underline motion-safe:active:not-disabled:scale-[0.985]',
        $attrs.class,
      ]"
      :aria-label="ariaLabel"
      @click="toggleLocale"
    >
      <span
        lang="zh-CN"
        class="inline-flex items-center gap-1 min-w-0"
        :class="isZh && 'text-ink font-ui-semibold'"
      >
        <Icon :icon="Globe" :size="15" />
        {{ t(locale, "localeShortZh") }}
      </span>
      <span class="text-metadata px-0.5" aria-hidden="true">/</span>
      <span lang="en" :class="!isZh && 'text-ink font-ui-semibold'">
        {{ t(locale, "localeShortEn") }}
      </span>
    </Button>
  </Tooltip>
</template>
