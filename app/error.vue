<script setup lang="ts">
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
    <div class="mx-auto grid min-w-0 max-w-[var(--stream)] content-start gap-4">
      <p class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ statusCode }}
      </p>
      <h1
        :class="[
          'font-serif font-reading-semibold [overflow-wrap:anywhere] leading-[1.3] md:leading-[1.25]',
          locale === 'en'
            ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
            : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
        ]"
      >
        {{ title }}
      </h1>
      <div>
        <a
          class="inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline"
          href="/"
          @click.prevent="handleBackHome"
        >
          {{ t(locale, "notFoundBack") }}
        </a>
      </div>
    </div>
  </main>
  <footer
    class="pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] transition-[border-color] duration-180 ease-out md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]"
  >
    <div
      class="mx-auto flex min-w-0 max-w-[var(--stream)] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 lg:max-w-[var(--home-measure)]"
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
          class="inline-flex min-h-8 items-center justify-center gap-1.5 font-sans font-ui-medium text-[13px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline"
          href="/rss"
          @click.prevent="clearError({ redirect: '/rss' })"
        >
          {{ t(locale, "navRss") }}
        </a>
      </div>
    </div>
  </footer>
  <SearchModal ref="searchModalRef" :locale="locale" />
</template>
