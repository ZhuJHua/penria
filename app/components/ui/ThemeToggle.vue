<script setup lang="ts">
import { Monitor, Moon, Sun } from "@lucide/vue";
import type { ClassValue } from "clsx";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t, tf } from "#shared/i18n";
import { useThemeCycle } from "~/composables/useThemeCycle";
import { useSiteStore } from "~/stores/site";
import { buttonVariants } from "./Button.vue";
import Icon from "./Icon.vue";
import { cn } from "./utils";

const props = defineProps<{
  class?: ClassValue;
}>();

const { locale, theme } = storeToRefs(useSiteStore());
const cycleTheme = useThemeCycle();

const label = computed(() =>
  theme.value === "light"
    ? t(locale.value, "themeLight")
    : theme.value === "dark"
      ? t(locale.value, "themeDark")
      : t(locale.value, "themeSystem"),
);

const ariaLabel = computed(() => tf(locale.value, "themeSwitchAria", { current: label.value }));
</script>

<template>
  <button
    type="button"
    :class="cn(buttonVariants({ variant: 'icon' }), props.class)"
    :aria-label="ariaLabel"
    :title="label"
    @click="cycleTheme"
  >
    <Icon :icon="Sun" :size="16" class="hidden [[data-theme-pref=light]_&]:inline-block" />
    <Icon :icon="Moon" :size="16" class="hidden [[data-theme-pref=dark]_&]:inline-block" />
    <Icon :icon="Monitor" :size="16" class="hidden [[data-theme-pref=system]_&]:inline-block" />
  </button>
</template>
