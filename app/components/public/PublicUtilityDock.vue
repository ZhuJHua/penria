<script setup lang="ts">
import { Languages, LayoutDashboard, Monitor, Moon, Rss, Search, Sun } from "@lucide/vue";
import { type Locale, t, tf } from "#shared/i18n";
import type { ThemePreference } from "#shared/lib/theme";
import IconButton from "~/components/ui/IconButton.vue";
import Tooltip from "~/components/ui/Tooltip.vue";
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

const dockBtnClass = computed(() =>
  isTouch.value
    ? "size-11 md:w-11 md:min-h-11 text-metadata [&>svg]:size-5"
    : "size-8 min-w-8 min-h-8 md:w-8 md:min-h-8 text-metadata [&>svg]:size-[15px]",
);

const dockLinkClass = computed(() =>
  isTouch.value
    ? "inline-flex size-11 items-center justify-center rounded-control text-metadata no-underline transition-[scale,color,background-color] duration-150 ease-ink hover:bg-inset hover:text-ink hover:no-underline motion-safe:active:scale-[0.985]"
    : "inline-flex size-8 [@media(pointer:coarse)]:min-w-(--touch-target) [@media(pointer:coarse)]:min-h-(--touch-target) items-center justify-center rounded-control text-metadata no-underline transition-[scale,color,background-color] duration-150 ease-ink hover:bg-inset hover:text-ink hover:no-underline motion-safe:active:scale-[0.985]",
);
</script>

<template>
  <div :class="containerClass">
    <IconButton
      v-if="showSearch"
      :label="t(locale, 'searchArticles')"
      shortcut="⌘K"
      :class="dockBtnClass"
      @click="emit('openSearch')"
    >
      <Search :size="iconSize" :stroke-width="iconStroke" aria-hidden="true" />
    </IconButton>
    <IconButton :label="themeAriaLabel" :class="dockBtnClass" @click="cycleTheme">
      <Sun
        v-if="theme === 'light'"
        :size="iconSize"
        :stroke-width="iconStroke"
        aria-hidden="true"
      />
      <Moon
        v-else-if="theme === 'dark'"
        :size="iconSize"
        :stroke-width="iconStroke"
        aria-hidden="true"
      />
      <Monitor v-else :size="iconSize" :stroke-width="iconStroke" aria-hidden="true" />
    </IconButton>
    <IconButton :label="nextLangAriaLabel" :class="dockBtnClass" @click="emit('toggleLocale')">
      <Languages :size="iconSize" :stroke-width="iconStroke" aria-hidden="true" />
    </IconButton>
    <Tooltip v-if="showRss" :content="t(locale, 'navRss')" decorative>
      <NuxtLink
        to="/rss"
        :aria-current="normalizedPath === '/rss' ? 'page' : undefined"
        :class="[dockLinkClass, 'aria-[current=page]:bg-inset aria-[current=page]:text-ink']"
        :aria-label="t(locale, 'navRss')"
        @click="emit('navigate')"
      >
        <Rss :size="iconSize" :stroke-width="iconStroke" aria-hidden="true" />
      </NuxtLink>
    </Tooltip>
    <Tooltip v-if="showAdmin" :content="t(locale, 'navAdmin')" decorative>
      <NuxtLink
        to="/admin"
        external
        :class="dockLinkClass"
        :aria-label="t(locale, 'navAdmin')"
        @click="emit('navigate')"
      >
        <LayoutDashboard :size="iconSize" :stroke-width="iconStroke" aria-hidden="true" />
      </NuxtLink>
    </Tooltip>
  </div>
</template>
