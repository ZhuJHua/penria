<script lang="ts">
import { buttonVariants } from "./Button.vue";
import { cn, tv } from "./tv";

const localeToggleStyles = tv({
  slots: {
    button: [
      buttonVariants({ variant: "quiet" }),
      "min-h-10 md:min-h-[34px] hover:not-disabled:no-underline motion-safe:active:not-disabled:scale-[0.985]",
    ],
    zh: "inline-flex items-center gap-1 min-w-0",
    sep: "text-metadata px-0.5",
    en: "",
  },
  variants: {
    activeZh: {
      true: {
        zh: "text-ink font-ui-semibold",
      },
      false: {
        en: "text-ink font-ui-semibold",
      },
    },
  },
});
</script>

<script setup lang="ts">
import { Globe } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, useAttrs } from "vue";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import type { UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import Tooltip from "./Tooltip.vue";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  class?: UiClassValue;
}>();

const attrs = useAttrs();
const siteStore = useSiteStore();
const { locale } = storeToRefs(siteStore);
const { toggleLocale } = siteStore;

const isZh = computed(() => locale.value === "zh-CN");
const styles = computed(() => localeToggleStyles({ activeZh: isZh.value }));
const ariaLabel = computed(() =>
  isZh.value ? t(locale.value, "switchToEnglish") : t(locale.value, "switchToChinese"),
);
</script>

<template>
  <Tooltip :content="ariaLabel" decorative side="top">
    <button
      v-bind="{ ...attrs, 'aria-describedby': undefined }"
      type="button"
      :class="cn(styles.button(), props.class)"
      :aria-label="ariaLabel"
      @click="toggleLocale"
    >
      <span lang="zh-CN" :class="styles.zh()">
        <Icon :icon="Globe" :size="15" />
        {{ t(locale, "localeShortZh") }}
      </span>
      <span :class="styles.sep()" aria-hidden="true">/</span>
      <span lang="en" :class="styles.en()">
        {{ t(locale, "localeShortEn") }}
      </span>
    </button>
  </Tooltip>
</template>
