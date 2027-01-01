<script setup lang="ts">
import { Languages, LayoutDashboard, Monitor, Moon, Rss, Search, Sun } from "@lucide/vue";
import { Button, Icon, IconButton, Tooltip } from "@penria/ui";
import { NuxtLink } from "#components";
import { type Locale, t, tf } from "#shared/i18n";
import type { ThemePreference } from "#shared/lib/theme";
import { useThemeCycle } from "~/composables/useThemeCycle";

const props = withDefaults(
  defineProps<{
    locale: Locale;
    theme: ThemePreference;
    showSearch?: boolean;
    showRss?: boolean;
    showAdmin?: boolean;
    size?: "compact" | "touch";
  }>(),
  {
    showSearch: true,
    showRss: true,
    showAdmin: true,
    size: "compact",
  },
);

const emit = defineEmits<{
  openSearch: [];
  toggleLocale: [];
  navigate: [];
}>();

const route = useRoute();
const cycleTheme = useThemeCycle();
const normalizedPath = computed(() => route.path.replace(/\/$/, "") || "/");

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

const nextLangAriaLabel = computed(() =>
  t(props.locale, props.locale === "en" ? "switchToChinese" : "switchToEnglish"),
);

const isTouch = computed(() => props.size === "touch");
const iconSize = computed(() => (isTouch.value ? 20 : 15));
const iconStroke = computed(() => (isTouch.value ? 1.75 : undefined));

const containerClass = computed(() =>
  isTouch.value
    ? "flex w-full items-center justify-between gap-1"
    : "-ml-1.5 flex items-center gap-1",
);

/** One square for buttons and links, so the row stays even. */
const itemClass = computed(() =>
  isTouch.value
    ? "min-w-touch min-h-touch md:min-w-touch md:min-h-touch text-metadata"
    : "md:min-h-8 text-metadata",
);
</script>

<template>
  <div :class="containerClass">
    <IconButton
      v-if="showSearch"
      :label="t(locale, 'searchArticles')"
      shortcut="⌘K"
      :class="itemClass"
      @click="emit('openSearch')"
    >
      <Icon :icon="Search" :size="iconSize" :stroke-width="iconStroke" />
    </IconButton>
    <IconButton :label="themeAriaLabel" :class="itemClass" @click="cycleTheme">
      <Icon v-if="theme === 'light'" :icon="Sun" :size="iconSize" :stroke-width="iconStroke" />
      <Icon v-else-if="theme === 'dark'" :icon="Moon" :size="iconSize" :stroke-width="iconStroke" />
      <Icon v-else :icon="Monitor" :size="iconSize" :stroke-width="iconStroke" />
    </IconButton>
    <IconButton :label="nextLangAriaLabel" :class="itemClass" @click="emit('toggleLocale')">
      <Icon :icon="Languages" :size="iconSize" :stroke-width="iconStroke" />
    </IconButton>
    <Tooltip v-if="showRss" :content="t(locale, 'navRss')" decorative>
      <Button
        :as="NuxtLink"
        variant="icon"
        to="/rss"
        :aria-current="normalizedPath === '/rss' ? 'page' : undefined"
        :class="[itemClass, 'aria-[current=page]:bg-inset aria-[current=page]:text-ink']"
        :aria-label="t(locale, 'navRss')"
        @click="emit('navigate')"
      >
        <Icon :icon="Rss" :size="iconSize" :stroke-width="iconStroke" />
      </Button>
    </Tooltip>
    <Tooltip v-if="showAdmin" :content="t(locale, 'navAdmin')" decorative>
      <Button
        :as="NuxtLink"
        variant="icon"
        to="/admin"
        external
        :class="itemClass"
        :aria-label="t(locale, 'navAdmin')"
        @click="emit('navigate')"
      >
        <Icon :icon="LayoutDashboard" :size="iconSize" :stroke-width="iconStroke" />
      </Button>
    </Tooltip>
  </div>
</template>
