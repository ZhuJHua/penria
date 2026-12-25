<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n";
import { LocaleToggle, ThemeToggle } from "~/components/ui";
import { useStickyHeaderMetrics } from "~/composables/useInkIndicator";
import { useSiteStore } from "~/stores/site";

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

const { site, locale } = storeToRefs(useSiteStore());
useStickyHeaderMetrics();

const isSetup = computed(() => props.variant === "setup");
const resolvedShowSiteLink = computed(() => props.showSiteLink ?? !isSetup.value);
const resolvedHideLocaleToggle = computed(() => props.hideLocaleToggle ?? isSetup.value);
const resolvedCompactHeader = computed(() => props.compactHeader ?? isSetup.value);
const measureClass = computed(() =>
  isSetup.value ? "min-w-0 max-w-[680px] mx-auto" : "min-w-0 max-w-[660px] mx-auto",
);
const bodyClass = computed(() =>
  isSetup.value ? "min-w-0 max-w-[680px] mx-auto" : "min-w-0 max-w-[420px] mx-auto",
);
const label = computed(
  () =>
    props.editionLabel ??
    (isSetup.value ? t(locale.value, "setupHeading") : t(locale.value, "editorialDesk")),
);
const year = new Date().getFullYear();
</script>

<template>
  <a
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-skip) focus:bg-paper focus:text-ink focus:border focus:border-hairline focus:px-4 focus:py-2 focus:no-underline"
    href="#main"
  >
    {{ t(locale, "skipToContent") }}
  </a>

  <header
    id="site-header"
    class="sticky top-0 z-(--z-header) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div :class="measureClass">
      <div
        :class="[
          'flex flex-wrap items-center justify-between gap-2 md:gap-x-4',
          resolvedCompactHeader ? 'min-h-[48px] pt-0' : 'min-h-[48px] md:min-h-[55px] pt-1',
        ]"
      >
        <a
          v-if="resolvedShowSiteLink"
          class="inline-flex flex-wrap items-baseline gap-x-2 md:gap-x-3 gap-y-0.5 min-w-0 no-underline"
          href="/"
        >
          <span
            :class="[
              'font-serif font-reading-bold leading-[1.08] tracking-[-0.025em] wrap-anywhere text-ink',
              resolvedCompactHeader ? 'text-[24px]' : 'text-[26px] md:text-[30px]',
            ]"
          >
            {{ site.title }}
          </span>
          <span
            class="font-sans font-ui-regular text-[13px]/[1.5] text-metadata tracking-[0.02em] whitespace-nowrap"
          >
            {{ label }}
          </span>
        </a>
        <span
          v-else
          class="inline-flex flex-wrap items-baseline gap-x-2 md:gap-x-3 gap-y-0.5 min-w-0"
        >
          <span
            :class="[
              'font-serif font-reading-bold leading-[1.08] tracking-[-0.025em] wrap-anywhere text-ink',
              resolvedCompactHeader ? 'text-[24px]' : 'text-[26px] md:text-[30px]',
            ]"
          >
            Penria
          </span>
          <span
            class="font-sans font-ui-regular text-[13px]/[1.5] text-metadata tracking-[0.02em] whitespace-nowrap"
          >
            {{ label }}
          </span>
        </span>

        <div class="flex flex-wrap items-center gap-x-1 md:gap-x-4 gap-y-1 flex-none">
          <ThemeToggle />
          <LocaleToggle v-if="!resolvedHideLocaleToggle" />
          <a
            v-if="resolvedShowSiteLink"
            class="inline-flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] whitespace-nowrap no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink"
            href="/"
          >
            {{ t(locale, "viewSite") }}
          </a>
        </div>
      </div>
    </div>
  </header>

  <main
    id="main"
    class="flex-1 pt-(--top-gap) pb-14 md:pb-[72px] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))]"
    tabindex="-1"
  >
    <div :class="bodyClass">
      <slot />
    </div>
  </main>

  <footer
    class="pt-0 pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div
      :class="[
        'border-t border-hairline flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4',
        measureClass,
      ]"
    >
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        <span>{{ isSetup ? "Penria" : site.title }}</span> · {{ label }}
        <span aria-hidden="true">/</span> {{ year }}
      </p>
      <a
        v-if="resolvedShowSiteLink"
        class="inline-flex items-center justify-center gap-1.5 min-h-[32px] p-0 border-0 bg-transparent text-secondary text-[13px]/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:text-ink hover:underline transition-colors duration-160 ease-ink"
        href="/"
      >
        {{ t(locale, "viewSite") }}
      </a>
    </div>
  </footer>
</template>
