<script setup lang="ts">
import { ArrowLeft, Menu, Search } from "lucide-vue-next";
import { t } from "#shared/i18n";
import PublicMenuDrawer from "~/components/public/PublicMenuDrawer.vue";
import PublicSidebar from "~/components/public/PublicSidebar.vue";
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

const route = useRoute();
const { site, navigation, sidebar, locale, theme, cycleTheme, toggleLocale } = useSiteState();
useSystemThemeSync();

const searchModalRef = ref<{ open: () => void } | null>(null);
const drawerOpen = ref(false);
const year = new Date().getFullYear();

const hasSidebar = computed(() => !props.isError && route.meta.publicRail === "sidebar");

function handleKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    drawerOpen.value = false;
    searchModalRef.value?.open();
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
});

const footerLinkClass =
  "inline-flex min-h-7 items-center font-sans font-ui-regular text-[12.5px] leading-normal text-metadata no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline";

const topIconBtnClass =
  "inline-flex size-8 items-center justify-center rounded-md text-metadata transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink";
</script>

<template>
  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:border focus:border-hairline focus:bg-paper focus:px-4 focus:py-2 focus:text-ink focus:no-underline"
  >
    {{ t(locale, "skipToContent") }}
  </a>

  <!-- Minimal non-sticky top bar: hidden on desktop when the B1 right sidebar is visible -->
  <header
    :class="[
      'pt-5 pb-1 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] md:pt-7 md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]',
      hasSidebar && 'lg:hidden',
    ]"
  >
    <div class="mx-auto flex min-w-0 max-w-(--stream) items-center justify-between gap-4">
      <a
        v-if="props.isError"
        href="/"
        class="inline-flex items-center gap-1.5 font-serif font-reading-semibold text-[18px] leading-none text-ink no-underline hover:no-underline"
        @click.prevent="clearError({ redirect: '/' })"
      >
        <ArrowLeft :size="15" :stroke-width="1.65" class="text-metadata" aria-hidden="true" />
        <span>{{ site.title }}</span>
      </a>
      <NuxtLink
        v-else
        to="/"
        class="inline-flex items-center gap-1.5 font-serif font-reading-semibold text-[18px] leading-none text-ink no-underline transition-opacity duration-160 ease-ink hover:opacity-80 hover:no-underline"
      >
        <ArrowLeft
          v-if="!hasSidebar"
          :size="15"
          :stroke-width="1.65"
          class="text-metadata"
          aria-hidden="true"
        />
        <span>{{ site.title }}</span>
      </NuxtLink>

      <div class="-mr-1.5 flex items-center gap-1">
        <button
          type="button"
          :class="topIconBtnClass"
          :title="`${t(locale, 'searchArticles')} (⌘K / Ctrl K)`"
          :aria-label="t(locale, 'searchArticles')"
          @click="searchModalRef?.open()"
        >
          <Search :size="15" :stroke-width="1.65" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="topIconBtnClass"
          :title="t(locale, 'navMenu')"
          :aria-label="t(locale, 'navMenu')"
          @click="drawerOpen = true"
        >
          <Menu :size="15" :stroke-width="1.65" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>

  <main
    id="main"
    :class="[
      'flex-[1_0_auto] pb-14 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] md:pb-[72px] md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]',
      hasSidebar ? 'pt-5 md:pt-7 lg:pt-12' : 'pt-6 md:pt-8',
    ]"
    tabindex="-1"
    :data-copied="t(locale, 'copied')"
    :data-copy-failed="t(locale, 'copyFailed')"
  >
    <div
      v-if="hasSidebar"
      class="mx-auto grid min-w-0 max-w-(--stream) grid-cols-1 items-start gap-8 lg:max-w-(--home-measure) lg:grid-cols-[minmax(0,var(--stream))_var(--bookmark-rail)] lg:justify-between lg:gap-10"
    >
      <div class="min-w-0">
        <slot />
      </div>
      <PublicSidebar
        :site="site"
        :navigation="navigation"
        :sidebar="sidebar"
        :locale="locale"
        :theme="theme"
        @open-search="searchModalRef?.open()"
        @cycle-theme="cycleTheme"
        @toggle-locale="toggleLocale"
      />
    </div>
    <slot v-else />
  </main>

  <footer
    class="pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] transition-[border-color] duration-180 ease-out md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]"
  >
    <div
      :class="[
        'mx-auto flex min-w-0 max-w-(--stream) flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-hairline pt-4',
        hasSidebar && 'lg:max-w-(--home-measure)',
      ]"
    >
      <div
        class="inline-flex flex-wrap items-center gap-x-3 gap-y-1 font-sans font-ui-regular text-[12.5px] leading-[1.65] text-metadata tabular-nums"
      >
        <span>{{ site.title }} / {{ year }}</span>
        <span
          v-if="site.footerHtml"
          class="inline-flex flex-wrap items-center gap-x-3 gap-y-1 [&_a]:text-inherit [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-160 [&_a]:ease-ink [&_a:hover]:text-ink [&_a:hover]:underline [&_img]:inline-block [&_img]:max-h-4 [&_img]:w-auto [&_img]:align-[-2px]"
          v-html="site.footerHtml"
        />
      </div>
      <div class="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
        <a
          v-if="props.isError"
          :class="footerLinkClass"
          href="/rss"
          @click.prevent="clearError({ redirect: '/rss' })"
        >
          {{ t(locale, "navRss") }}
        </a>
        <NuxtLink v-else :class="footerLinkClass" to="/rss">
          {{ t(locale, "navRss") }}
        </NuxtLink>
        <a
          :class="footerLinkClass"
          href="https://github.com/ZhuJHua/penria"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t(locale, "poweredByPenria") }} ↗
        </a>
        <NuxtLink :class="footerLinkClass" to="/admin">
          {{ t(locale, "navAdmin") }}
        </NuxtLink>
      </div>
    </div>
  </footer>

  <PublicMenuDrawer
    :open="drawerOpen"
    :site="site"
    :navigation="navigation"
    :sidebar="sidebar"
    :locale="locale"
    :theme="theme"
    @close="drawerOpen = false"
    @open-search="searchModalRef?.open()"
    @cycle-theme="cycleTheme"
    @toggle-locale="toggleLocale"
  />
  <SearchModal ref="searchModalRef" :locale="locale" />
</template>
