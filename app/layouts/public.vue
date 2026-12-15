<script setup lang="ts">
import "~/assets/css/public.css";
import "~/assets/css/prose.css";
import { t } from "#shared/i18n";
import PublicHeader from "~/components/public/PublicHeader.vue";
import SearchModal from "~/components/public/SearchModal.vue";

const { ready, site, navigation, locale, theme, cycleTheme, toggleLocale, bindSystemTheme } =
  usePublicSite();
await ready;

if (navigation.value.admin) {
  setSsrResponseHeaders({ "Cache-Control": "private, no-store" });
}

usePublicSiteHead();

const searchModalRef = ref<{ open: () => void } | null>(null);
const year = new Date().getFullYear();

let unbindTheme: (() => void) | undefined;
onMounted(() => {
  unbindTheme = bindSystemTheme();
});
onBeforeUnmount(() => {
  unbindTheme?.();
});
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
    <slot />
  </main>
  <footer class="site-footer shell">
    <div class="footer-line home-width">
      <p class="meta">{{ site.title }} / {{ year }}</p>
      <div class="footer-extra meta">
        <span v-if="site.footerHtml" class="footer-custom" v-html="site.footerHtml" />
        <NuxtLink class="quiet" to="/rss">{{ t(locale, "navRss") }}</NuxtLink>
      </div>
    </div>
  </footer>
  <SearchModal ref="searchModalRef" :locale="locale" />
</template>
