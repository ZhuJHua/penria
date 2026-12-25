<script setup lang="ts">
import { ArrowLeft, ArrowUpRight, Menu, Search } from "lucide-vue-next";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n";
import { msUntilNextMotifDay } from "#shared/lib/motif";
import { clearPendingMotifBurst, onUnclaimedMotifBurst } from "~/components/public/motif/burst";
import MotifSeal from "~/components/public/motif/MotifSeal.vue";
import PublicColumns from "~/components/public/PublicColumns.vue";
import PublicMenuDrawer from "~/components/public/PublicMenuDrawer.vue";
import SearchModal from "~/components/public/SearchModal.vue";
import { useSystemThemeSync } from "~/composables/useSystemThemeSync";
import { useSiteStore } from "~/stores/site";
import { OPEN_SEARCH_KEY } from "~/utils/public-frame";

const props = withDefaults(
  defineProps<{
    isError?: boolean;
  }>(),
  {
    isError: false,
  },
);

const route = useRoute();
const siteStore = useSiteStore();
const { site, navigation, sidebar, locale, theme, resolvedTheme, effectiveMotif, motifDensity } =
  storeToRefs(siteStore);
const { cycleTheme, toggleLocale, refreshReferenceTime } = siteStore;
useSystemThemeSync();

const stageLoadFailed = ref(false);
const stageRetryKey = ref(0);

const MotifStage = defineAsyncComponent({
  loader: () => import("~/components/public/motif/MotifStage.vue"),
  errorComponent: () => null,
  onError(_error, _retry, fail) {
    stageLoadFailed.value = true;
    clearPendingMotifBurst();
    fail();
  },
});

function retryFailedStage() {
  if (!stageLoadFailed.value) return;
  stageLoadFailed.value = false;
  stageRetryKey.value++;
}

watch(effectiveMotif, () => {
  clearPendingMotifBurst();
  retryFailedStage();
});

const searchModalRef = ref<{ open: () => void } | null>(null);
const drawerRef = ref<{ closeAndRun: (afterClose?: () => void) => void } | null>(null);
const drawerOpen = ref(false);

const isListingPage = computed(() => !props.isError && route.meta.publicRail === "sidebar");

function openSearch() {
  if (drawerOpen.value && drawerRef.value) {
    drawerRef.value.closeAndRun(() => {
      searchModalRef.value?.open();
    });
    return;
  }
  searchModalRef.value?.open();
}

provide(OPEN_SEARCH_KEY, openSearch);

function handleKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openSearch();
  }
}

let motifDayTimer: ReturnType<typeof setTimeout> | null = null;

function clearMotifDayTimer() {
  if (motifDayTimer !== null) {
    clearTimeout(motifDayTimer);
    motifDayTimer = null;
  }
}

function scheduleMotifDayRollover() {
  clearMotifDayTimer();
  motifDayTimer = setTimeout(() => {
    refreshReferenceTime();
    scheduleMotifDayRollover();
  }, msUntilNextMotifDay());
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    refreshReferenceTime();
    scheduleMotifDayRollover();
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeydown);
  if (!props.isError) {
    onUnclaimedMotifBurst(retryFailedStage);
    refreshReferenceTime();
    scheduleMotifDayRollover();
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
  clearMotifDayTimer();
  if (!props.isError) {
    onUnclaimedMotifBurst(null);
    clearPendingMotifBurst();
  }
  document.removeEventListener("visibilitychange", handleVisibilityChange);
});

const mobileIconBtnClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-metadata transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink active:bg-inset";
</script>

<template>
  <ClientOnly>
    <MotifStage
      v-if="!props.isError && effectiveMotif"
      :key="stageRetryKey"
      :motif="effectiveMotif"
      :density="motifDensity"
      :resolved-theme="resolvedTheme"
    />
  </ClientOnly>

  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-skip) focus:border focus:border-hairline focus:bg-paper focus:px-4 focus:py-2 focus:text-ink focus:no-underline"
  >
    {{ t(locale, "skipToContent") }}
  </a>

  <!-- Mobile & error-page non-sticky top bar; desktop public routes use the unified right rail -->
  <header
    :class="[
      'pt-[calc(12px+env(safe-area-inset-top))] pb-1 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] md:pt-5 md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]',
      !props.isError && 'lg:hidden',
    ]"
  >
    <div class="mx-auto flex min-w-0 max-w-(--stream) items-center justify-between gap-3">
      <a
        v-if="props.isError"
        href="/"
        class="inline-flex min-h-11 min-w-0 items-center gap-2 font-serif font-reading-semibold text-[19px] leading-none text-ink no-underline hover:no-underline"
        @click.prevent="clearError({ redirect: '/' })"
      >
        <ArrowLeft
          :size="19"
          :stroke-width="1.75"
          class="shrink-0 text-metadata"
          aria-hidden="true"
        />
        <span class="min-w-0 truncate">{{ site.title }}</span>
      </a>
      <div v-else class="flex min-w-0 items-center gap-1.5">
        <NuxtLink
          to="/"
          class="inline-flex min-h-11 min-w-0 items-center gap-2 font-serif font-reading-semibold text-[19px] leading-none text-ink no-underline transition-opacity duration-160 ease-ink hover:opacity-80 hover:no-underline"
        >
          <ArrowLeft
            v-if="!isListingPage"
            :size="19"
            :stroke-width="1.75"
            class="shrink-0 text-metadata"
            aria-hidden="true"
          />
          <span class="min-w-0 truncate">{{ site.title }}</span>
        </NuxtLink>
        <MotifSeal v-if="effectiveMotif" :motif="effectiveMotif" :locale="locale" decorative />
      </div>

      <div class="-mr-2 flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          :class="mobileIconBtnClass"
          :title="`${t(locale, 'searchArticles')} (⌘K / Ctrl K)`"
          :aria-label="t(locale, 'searchArticles')"
          @click="openSearch"
        >
          <Search :size="21" :stroke-width="1.75" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="mobileIconBtnClass"
          :title="t(locale, 'navMenu')"
          :aria-label="t(locale, 'navMenu')"
          aria-haspopup="dialog"
          :aria-expanded="drawerOpen"
          aria-controls="public-menu-drawer"
          @click="drawerOpen = true"
        >
          <Menu :size="22" :stroke-width="1.75" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>

  <main
    id="main"
    :class="[
      'flex-[1_0_auto] pt-4 pb-14 pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] md:pt-7 md:pb-[72px] md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]',
      !props.isError && 'lg:pt-12',
    ]"
    tabindex="-1"
    :data-copied="t(locale, 'copied')"
    :data-copy-failed="t(locale, 'copyFailed')"
  >
    <PublicColumns v-if="isListingPage">
      <slot />
    </PublicColumns>
    <slot v-else />
  </main>

  <footer
    :class="[
      'pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-left))] pr-[max(clamp(18px,4.8vw,24px),env(safe-area-inset-right))] transition-[border-color] duration-180 ease-out md:pl-[max(32px,env(safe-area-inset-left))] md:pr-[max(32px,env(safe-area-inset-right))]',
      !props.isError && 'lg:hidden',
    ]"
  >
    <div class="@container mx-auto min-w-0 max-w-(--stream) border-t border-hairline pt-4">
      <div
        class="flex flex-col items-center gap-x-5 gap-y-1.5 text-center @min-[32rem]:flex-row @min-[32rem]:justify-between"
      >
        <a
          class="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap font-sans font-ui-regular text-[12px] leading-normal text-metadata no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline sm:min-h-9 sm:text-[12.5px]"
          href="https://github.com/ZhuJHua/penria"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t(locale, 'poweredByPenria')"
        >
          <span>Powered by</span>
          <span class="font-ui-semibold text-ink">Penria</span>
          <ArrowUpRight :size="12" :stroke-width="1.75" class="shrink-0" aria-hidden="true" />
        </a>
        <div
          v-if="site.footerHtml"
          class="inline-flex min-w-0 max-w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-center font-sans font-ui-regular text-[11px] leading-[1.65] text-metadata tabular-nums sm:gap-x-3 sm:text-[12.5px] @min-[32rem]:justify-end [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_a]:whitespace-nowrap [&_a]:text-inherit [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-160 [&_a]:ease-ink [&_a:hover]:text-ink [&_a:hover]:underline sm:[&_a]:min-h-8 [&_img]:inline-block [&_img]:max-h-4 [&_img]:w-auto [&_img]:align-[-2px]"
          v-html="site.footerHtml"
        />
      </div>
    </div>
  </footer>

  <PublicMenuDrawer
    ref="drawerRef"
    :open="drawerOpen"
    :is-error="props.isError"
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
