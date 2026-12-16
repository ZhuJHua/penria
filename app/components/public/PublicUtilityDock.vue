<script setup lang="ts">
import { Languages, Monitor, Moon, Search, Settings, Sun } from "lucide-vue-next";
import { type Locale, t, tf } from "#shared/i18n";
import type { ThemePreference } from "#shared/lib/theme";

const props = withDefaults(
  defineProps<{
    locale: Locale;
    theme: ThemePreference;
    showSearch?: boolean;
    showAdmin?: boolean;
  }>(),
  {
    showSearch: true,
    showAdmin: true,
  },
);

const emit = defineEmits<{
  openSearch: [];
  cycleTheme: [];
  toggleLocale: [];
}>();

const themeLabels: Record<ThemePreference, "themeSystem" | "themeLight" | "themeDark"> = {
  system: "themeSystem",
  light: "themeLight",
  dark: "themeDark",
};

const themeAriaLabel = computed(() =>
  tf(props.locale, "themeSwitchAria", {
    current: t(props.locale, themeLabels[props.theme]),
  }),
);

const nextLanguage = computed<Locale>(() => (props.locale === "en" ? "zh-CN" : "en"));
const nextLangAriaLabel = computed(() =>
  t(nextLanguage.value, nextLanguage.value === "en" ? "localeEn" : "localeZh"),
);

const iconBtnClass =
  "inline-flex size-8 items-center justify-center rounded-md text-metadata no-underline transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink";
</script>

<template>
  <div class="-ml-1.5 flex items-center gap-1">
    <button
      v-if="showSearch"
      type="button"
      :class="iconBtnClass"
      :title="`${t(locale, 'searchArticles')} (⌘K / Ctrl K)`"
      :aria-label="t(locale, 'searchArticles')"
      @click="emit('openSearch')"
    >
      <Search :size="15" :stroke-width="1.65" aria-hidden="true" />
    </button>
    <button
      type="button"
      :class="iconBtnClass"
      :title="themeAriaLabel"
      :aria-label="themeAriaLabel"
      @click="emit('cycleTheme')"
    >
      <Sun v-if="theme === 'light'" :size="15" :stroke-width="1.65" aria-hidden="true" />
      <Moon v-else-if="theme === 'dark'" :size="15" :stroke-width="1.65" aria-hidden="true" />
      <Monitor v-else :size="15" :stroke-width="1.65" aria-hidden="true" />
    </button>
    <button
      type="button"
      :class="iconBtnClass"
      :title="nextLangAriaLabel"
      :aria-label="nextLangAriaLabel"
      @click="emit('toggleLocale')"
    >
      <Languages :size="15" :stroke-width="1.65" aria-hidden="true" />
    </button>
    <NuxtLink
      v-if="showAdmin"
      to="/admin"
      :class="iconBtnClass"
      :title="t(locale, 'navAdmin')"
      :aria-label="t(locale, 'navAdmin')"
    >
      <Settings :size="15" :stroke-width="1.65" aria-hidden="true" />
    </NuxtLink>
  </div>
</template>
