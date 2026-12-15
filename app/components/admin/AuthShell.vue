<script setup lang="ts">
import { computed } from "vue";
import { t } from "#shared/i18n";
import { LocaleToggle, ThemeToggle, useStickyHeaderMetrics } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";

const props = withDefaults(
  defineProps<{
    variant?: "auth" | "setup";
    editionLabel?: string;
    showSiteLink?: boolean;
    hideLocaleToggle?: boolean;
    compactHeader?: boolean;
  }>(),
  {
    variant: "auth",
  },
);

const { site, locale } = useAdminLocale();
useStickyHeaderMetrics();

const isSetup = computed(() => props.variant === "setup");
const resolvedShowSiteLink = computed(() => props.showSiteLink ?? !isSetup.value);
const resolvedHideLocaleToggle = computed(() => props.hideLocaleToggle ?? isSetup.value);
const resolvedCompactHeader = computed(() => props.compactHeader ?? isSetup.value);
const measureClass = computed(() => (isSetup.value ? "stream setup-sheet" : "stream"));
const bodyClass = computed(() => (isSetup.value ? "stream setup-sheet" : "stream auth-sheet"));
const label = computed(
  () =>
    props.editionLabel ??
    (isSetup.value ? t(locale.value, "setupHeading") : t(locale.value, "editorialDesk")),
);
const year = new Date().getFullYear();
</script>

<template>
  <a class="skip-link" href="#main">
    {{ t(locale, "skipToContent") }}
  </a>

  <header
    id="site-header"
    :class="['site-header shell', resolvedCompactHeader && 'compact-header']"
  >
    <div :class="measureClass">
      <div class="header-line">
        <a v-if="resolvedShowSiteLink" class="brand" href="/">
          <span class="wordmark">{{ site.title }}</span>
          <span class="brand-edition">{{ label }}</span>
        </a>
        <span v-else class="brand">
          <span class="wordmark">Penria</span>
          <span class="brand-edition">{{ label }}</span>
        </span>

        <div class="utilities">
          <ThemeToggle />
          <LocaleToggle v-if="!resolvedHideLocaleToggle" />
          <a v-if="resolvedShowSiteLink" class="quiet utility-label" href="/">
            {{ t(locale, "viewSite") }}
          </a>
        </div>
      </div>
    </div>
  </header>

  <main id="main" class="app-main shell" tabindex="-1">
    <div :class="bodyClass">
      <slot />
    </div>
  </main>

  <footer class="site-footer shell">
    <div :class="['footer-line', measureClass]">
      <p class="meta">
        <span>{{ isSetup ? "Penria" : site.title }}</span> · {{ label }}
        <span aria-hidden="true">/</span> {{ year }}
      </p>
      <a v-if="resolvedShowSiteLink" class="quiet" href="/">
        {{ t(locale, "viewSite") }}
      </a>
    </div>
  </footer>
</template>
