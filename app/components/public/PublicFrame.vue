<script setup lang="ts">
import "~/assets/css/prose.css";
import { t } from "#shared/i18n";
import PublicHeader from "~/components/public/PublicHeader.vue";
import SearchModal from "~/components/public/SearchModal.vue";
import { useSiteState, useSystemThemeSync } from "~/composables/useSiteState";

const props = withDefaults(
  defineProps<{
    isError?: boolean;
  }>(),
  {
    isError: false,
  },
);

const { site, navigation, locale, theme, cycleTheme, toggleLocale } = useSiteState();
useSystemThemeSync();

const searchModalRef = ref<{ open: () => void } | null>(null);
const year = new Date().getFullYear();

const rssLinkClass =
  "inline-flex min-h-8 items-center justify-center gap-1.5 font-sans font-ui-medium text-[13px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline";
</script>

<template>
  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:border focus:border-hairline focus:bg-paper focus:px-4 focus:py-2 focus:text-ink focus:no-underline"
  >
    {{ t(locale, "skipToContent") }}
  </a>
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
    class="flex-[1_0_auto] pt-9 pb-14 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] md:pt-14 md:pb-[72px] md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]"
    tabindex="-1"
    :data-copied="t(locale, 'copied')"
    :data-copy-failed="t(locale, 'copyFailed')"
  >
    <slot />
  </main>
  <footer
    class="pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] transition-[border-color] duration-180 ease-out md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]"
  >
    <div
      class="mx-auto flex min-w-0 max-w-(--stream) flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 lg:max-w-(--home-measure)"
    >
      <p class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ site.title }} / {{ year }}
      </p>
      <div
        class="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
      >
        <span
          v-if="site.footerHtml"
          class="inline-flex flex-wrap items-center gap-x-3 gap-y-1 [&_a]:text-inherit [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-160 [&_a]:ease-ink [&_a:hover]:text-ink [&_a:hover]:underline [&_img]:inline-block [&_img]:max-h-4 [&_img]:w-auto [&_img]:align-[-2px]"
          v-html="site.footerHtml"
        />
        <a
          v-if="props.isError"
          :class="rssLinkClass"
          href="/rss"
          @click.prevent="clearError({ redirect: '/rss' })"
        >
          {{ t(locale, "navRss") }}
        </a>
        <NuxtLink v-else :class="rssLinkClass" to="/rss">
          {{ t(locale, "navRss") }}
        </NuxtLink>
      </div>
    </div>
  </footer>
  <SearchModal ref="searchModalRef" :locale="locale" />
</template>
