<script setup lang="ts">
import "~/assets/css/public.css";
import "~/assets/css/prose.css";
import type { NuxtError } from "#app";
import { t } from "#shared/i18n";
import { THEME_BOOT_SCRIPT } from "#shared/lib/theme";
import PublicHeader from "~/components/public/PublicHeader.vue";
import SearchModal from "~/components/public/SearchModal.vue";

const props = defineProps<{
  error: NuxtError;
}>();

const { ready, site, navigation, locale, theme, cycleTheme, toggleLocale, bindSystemTheme } =
  usePublicSite();
await ready.catch(() => undefined);

usePublicSiteHead();

const statusCode = computed(() => props.error.statusCode || 500);
const title = computed(() =>
  statusCode.value === 404
    ? t(locale.value, "notFoundTitle")
    : props.error.statusMessage || t(locale.value, "errorGeneric"),
);

useHead(() => ({
  title: `${title.value} · ${site.value.title}`,
  meta: [
    { key: "charset", charset: "utf-8" },
    {
      key: "viewport",
      name: "viewport",
      content: "width=device-width, initial-scale=1, viewport-fit=cover",
    },
    { key: "robots", name: "robots", content: "noindex, nofollow" },
  ],
  script: [{ key: "penria-theme-boot", innerHTML: THEME_BOOT_SCRIPT }],
}));

const searchModalRef = ref<{ open: () => void } | null>(null);
const year = new Date().getFullYear();

let unbindTheme: (() => void) | undefined;
onMounted(() => {
  unbindTheme = bindSystemTheme();
});
onBeforeUnmount(() => {
  unbindTheme?.();
});

function handleBackHome() {
  void clearError({ redirect: "/" });
}
</script>

<template>
  <a href="#main" class="skip-link">{{ t(locale, "skipToContent") }}</a>
  <PublicHeader
    :site-title="site.title"
    :navigation="navigation"
    :locale="locale"
    :theme="theme"
    @open-search="searchModalRef?.open()"
    @cycle-theme="cycleTheme"
    @toggle-locale="toggleLocale"
  />
  <main
    id="main"
    class="app-main shell"
    tabindex="-1"
    :data-copied="t(locale, 'copied')"
    :data-copy-failed="t(locale, 'copyFailed')"
  >
    <div class="stream form-stack">
      <p class="meta">{{ statusCode }}</p>
      <h1 class="page-title">{{ title }}</h1>
      <div>
        <a class="quiet" href="/" @click.prevent="handleBackHome">
          {{ t(locale, "notFoundBack") }}
        </a>
      </div>
    </div>
  </main>
  <footer class="site-footer shell">
    <div class="footer-line home-width">
      <p class="meta">{{ site.title }} / {{ year }}</p>
      <div class="footer-extra meta">
        <span v-if="site.footerHtml" class="footer-custom" v-html="site.footerHtml" />
        <a class="quiet" href="/rss" @click.prevent="clearError({ redirect: '/rss' })">
          {{ t(locale, "navRss") }}
        </a>
      </div>
    </div>
  </footer>
  <SearchModal ref="searchModalRef" :locale="locale" />
</template>
