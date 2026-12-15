<script setup lang="ts">
import { Monitor, Moon, Sun } from "lucide-vue-next";
import { computed } from "vue";
import { t, tf } from "#shared/i18n";
import { useAdminLocale } from "~/composables/useAdminLocale";
import Icon from "./Icon.vue";

const { locale, theme, cycleTheme } = useAdminLocale();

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
    class="quiet icon-button"
    :aria-label="ariaLabel"
    :title="label"
    @click="cycleTheme"
  >
    <Icon :icon="Sun" class="theme-glyph theme-light" />
    <Icon :icon="Moon" class="theme-glyph theme-dark" />
    <Icon :icon="Monitor" class="theme-glyph theme-system" />
  </button>
</template>
