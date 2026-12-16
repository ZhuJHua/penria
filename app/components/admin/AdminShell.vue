<script setup lang="ts">
import { LogOut } from "lucide-vue-next";
import { computed, ref } from "vue";
import { t } from "#shared/i18n";
import { Icon, LocaleToggle, ThemeToggle } from "~/components/ui";
import { useInkIndicator, useStickyHeaderMetrics } from "~/composables/useInkIndicator";
import { useSiteState } from "~/composables/useSiteState";

const links = [
  ["/admin", "navArticles"],
  ["/admin/moments", "navMoments"],
  ["/admin/pages", "navPages"],
  ["/admin/comments", "navLetters"],
  ["/admin/taxonomy", "navTaxonomy"],
  ["/admin/media", "navMedia"],
  ["/admin/settings", "navSettings"],
] as const;

const props = withDefaults(
  defineProps<{
    uncontained?: boolean;
  }>(),
  {
    uncontained: false,
  },
);

const emit = defineEmits<{
  signOut: [];
}>();

const route = useRoute();
const { site, locale } = useSiteState();

const activeNavId = computed(() => {
  const pathname = route.path.replace(/\/$/, "");
  if (pathname.startsWith("/admin/posts/")) return "/admin";
  if (pathname.startsWith("/admin/pages/")) return "/admin/pages";
  return pathname || "/admin";
});

const navRef = ref<HTMLElement | null>(null);
useStickyHeaderMetrics();
useInkIndicator(navRef, () => `${activeNavId.value}:${locale.value}`, "underline");

const year = new Date().getFullYear();
</script>

<template>
  <a
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-20 focus:bg-paper focus:text-ink focus:border focus:border-hairline focus:px-4 focus:py-2 focus:no-underline"
    href="#main"
  >
    {{ t(locale, "skipToContent") }}
  </a>

  <header
    id="site-header"
    class="sticky top-0 z-30 bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div
      class="min-w-0 max-w-[920px] mx-auto flex flex-wrap md:flex-nowrap items-center gap-x-3 md:gap-x-3.5 lg:gap-x-5 md:min-h-[54px] lg:min-h-14"
    >
      <NuxtLink
        to="/admin"
        class="order-1 md:order-none flex-1 md:flex-none min-w-0 min-h-[40px] md:min-h-0 inline-flex items-center md:items-baseline gap-x-2 no-underline"
      >
        <span
          class="font-serif font-reading-bold text-[19px] md:text-[20px] leading-[1.15] tracking-[-0.02em] whitespace-nowrap truncate text-ink"
        >
          {{ site.title }}
        </span>
        <span
          class="hidden lg:inline font-sans font-ui-regular text-[13px]/[1.5] text-metadata tracking-[0.02em] whitespace-nowrap"
        >
          {{ t(locale, "editorialDesk") }}
        </span>
      </NuxtLink>

      <nav
        ref="navRef"
        class="group/nav relative isolate order-3 md:order-none basis-full md:basis-auto md:flex-1 min-w-0 min-h-[36px] md:min-h-[54px] lg:min-h-14 flex flex-nowrap items-center gap-x-3.5 lg:gap-x-4 overflow-x-auto overflow-y-hidden no-scrollbar -ml-[max(var(--gutter),env(safe-area-inset-left))] -mr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[calc(max(var(--gutter),env(safe-area-inset-right))+16px)] scroll-px-[max(var(--gutter),env(safe-area-inset-left))] md:mx-0 md:px-0 md:scroll-px-4"
        data-ink-group="admin-nav"
        data-ink-scrollable=""
        :aria-label="t(locale, 'editorialDesk')"
      >
        <NuxtLink
          v-for="[ href, key ] in links"
          :key="href"
          :to="href"
          class="flex-none whitespace-nowrap inline-flex items-center justify-center min-h-[36px] md:min-h-[54px] lg:min-h-14 p-0 border-0 text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-normal md:tracking-[0.02em] no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1.5px_var(--ink)] group-data-[ink-ready]/nav:aria-[current]:shadow-none"
          :aria-current="href === activeNavId ? 'page' : undefined"
        >
          {{ t(locale, key) }}
        </NuxtLink>
      </nav>

      <div class="order-2 md:order-none flex-none ml-auto flex items-center gap-x-2.5 sm:gap-x-3">
        <ThemeToggle />
        <LocaleToggle />
        <a
          class="inline-flex items-center justify-center gap-1.5 min-h-[38px] md:min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[13px] md:text-[14px] leading-[1.5] font-sans font-ui-medium tracking-[0.02em] whitespace-nowrap no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink"
          href="/"
        >
          {{ t(locale, "viewSite") }}
        </a>

        <button
          type="button"
          class="inline-flex items-center justify-center gap-1.5 min-h-[38px] md:min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[13px] md:text-[14px] leading-[1.5] font-sans font-ui-medium tracking-[0.02em] whitespace-nowrap no-underline hover:no-underline hover:text-ink transition-[transform,color] duration-160 ease-ink active:scale-[0.985]"
          @click="emit('signOut')"
        >
          <Icon :icon="LogOut" :size="15" />
          {{ t(locale, "signOut") }}
        </button>
      </div>
    </div>
  </header>

  <main
    id="main"
    class="flex-1 pt-(--top-gap) pb-14 md:pb-[72px] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))]"
    tabindex="-1"
  >
    <slot v-if="props.uncontained" />
    <div v-else class="min-w-0 max-w-[920px] mx-auto">
      <slot />
    </div>
  </main>

  <footer
    class="pt-0 pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div
      class="min-w-0 max-w-[920px] mx-auto border-t border-hairline flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4"
    >
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        <span>{{ site.title }}</span> · {{ t(locale, "editorialDesk") }}
        <span aria-hidden="true">/</span> {{ year }}
      </p>
      <a
        class="inline-flex items-center justify-center gap-1.5 min-h-[32px] p-0 border-0 bg-transparent text-secondary text-[13px]/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:text-ink hover:underline transition-colors duration-160 ease-ink"
        href="/"
      >
        {{ t(locale, "viewSite") }}
      </a>
    </div>
  </footer>
</template>
