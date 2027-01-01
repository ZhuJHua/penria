<script setup lang="ts">
import {
  BookOpen,
  ExternalLink,
  FileText,
  Image,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Sparkles,
  Tags,
} from "@lucide/vue";
import { Button, Dialog, Icon, IconButton, useInkIndicator } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed, ref } from "vue";
import { t } from "#shared/i18n/admin";
import LocaleToggle from "~/components/app/LocaleToggle.vue";
import ThemeToggle from "~/components/app/ThemeToggle.vue";
import { useNavDrawer } from "~/composables/useNavDrawer";
import { useStickyHeaderMetrics } from "~/composables/useStickyHeaderMetrics";
import { useSiteStore } from "~/stores/site";

const links = [
  { href: "/admin", key: "navArticles", icon: BookOpen },
  { href: "/admin/moments", key: "navMoments", icon: Sparkles },
  { href: "/admin/pages", key: "navPages", icon: FileText },
  { href: "/admin/comments", key: "navLetters", icon: MessageSquare },
  { href: "/admin/taxonomy", key: "navTaxonomy", icon: Tags },
  { href: "/admin/media", key: "navMedia", icon: Image },
  { href: "/admin/settings", key: "navSettings", icon: Settings },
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
const { site, locale } = storeToRefs(useSiteStore());

const activeNavId = computed(() => {
  const pathname = route.path.replace(/\/$/, "");
  if (pathname.startsWith("/admin/posts/")) return "/admin";
  if (pathname.startsWith("/admin/pages/")) return "/admin/pages";
  return pathname || "/admin";
});

const navRef = ref<HTMLElement | null>(null);
useStickyHeaderMetrics();
useInkIndicator(navRef, () => `${activeNavId.value}:${locale.value}`, "underline");

const drawerOpen = ref(false);
const { requestClose, onCloseAutoFocus } = useNavDrawer({
  open: () => drawerOpen.value,
  close: () => {
    drawerOpen.value = false;
  },
  routePath: () => route.fullPath,
});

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
    class="sticky top-0 z-(--z-header) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-theme ease-out"
  >
    <div
      class="min-w-0 max-w-[1200px] mx-auto flex flex-nowrap items-center justify-between lg:justify-start gap-x-4 xl:gap-x-5 min-h-[54px] lg:min-h-14"
    >
      <NuxtLink
        to="/admin"
        class="min-w-0 flex-1 lg:flex-none lg:max-w-[170px] xl:max-w-[240px] min-h-touch lg:min-h-0 inline-flex items-center lg:items-baseline gap-x-2 no-underline hover:no-underline"
      >
        <span
          class="min-w-0 font-serif font-reading-bold text-heading-sm leading-[1.15] tracking-[-0.02em] whitespace-nowrap truncate text-ink"
        >
          {{ site.title }}
        </span>
        <span
          class="hidden xl:inline shrink-0 font-sans font-ui-regular text-meta/[1.5] text-metadata tracking-[0.02em] whitespace-nowrap"
        >
          {{ t(locale, "editorialDesk") }}
        </span>
      </NuxtLink>

      <IconButton
        :label="t(locale, 'navMenu')"
        aria-haspopup="dialog"
        :aria-expanded="drawerOpen"
        aria-controls="admin-menu-drawer"
        class="lg:hidden -mr-2 size-touch md:w-touch md:min-h-touch shrink-0 rounded-card active:bg-inset [&>svg]:size-[22px]"
        @click="drawerOpen = true"
      >
        <Menu :size="22" :stroke-width="1.75" aria-hidden="true" />
      </IconButton>

      <nav
        ref="navRef"
        class="group/nav relative isolate hidden lg:flex flex-1 min-w-0 min-h-14 flex-nowrap items-center gap-x-3.5 xl:gap-x-4"
        data-ink-group=""
        :aria-label="t(locale, 'editorialDesk')"
      >
        <NuxtLink
          v-for="item in links"
          :key="item.href"
          :to="item.href"
          class="flex-none whitespace-nowrap inline-flex items-center justify-center min-h-14 p-0 border-0 text-secondary text-control/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:no-underline hover:text-ink transition-colors duration-fast ease-ink aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1.5px_var(--ink)] group-data-[ink-ready]/nav:aria-[current]:shadow-none"
          :aria-current="item.href === activeNavId ? 'page' : undefined"
        >
          {{ t(locale, item.key) }}
        </NuxtLink>
      </nav>

      <div class="hidden lg:flex flex-none ml-auto items-center gap-x-2.5 xl:gap-x-3">
        <ThemeToggle />
        <LocaleToggle />
        <a
          class="inline-flex items-center justify-center gap-1.5 min-h-quiet p-0 border-0 bg-transparent text-secondary text-control/[1.5] font-sans font-ui-medium tracking-[0.02em] whitespace-nowrap no-underline hover:no-underline hover:text-ink transition-colors duration-fast ease-ink"
          href="/"
        >
          {{ t(locale, "viewSite") }}
        </a>

        <Button
          variant="quiet"
          class="whitespace-nowrap hover:no-underline motion-safe:active:scale-[0.985]"
          @click="emit('signOut')"
        >
          <Icon :icon="LogOut" :size="15" />
          {{ t(locale, "signOut") }}
        </Button>
      </div>
    </div>
  </header>

  <Dialog
    id="admin-menu-drawer"
    v-model:open="drawerOpen"
    variant="menu"
    :title="t(locale, 'navMenu')"
    @close-auto-focus="onCloseAutoFocus"
  >
    <template #header>
      <NuxtLink
        to="/admin"
        class="inline-flex min-w-0 items-baseline gap-2 py-3 no-underline hover:no-underline"
        @click="requestClose()"
      >
        <span
          class="truncate font-serif font-reading-semibold text-heading-sm leading-none text-ink"
        >
          {{ site.title }}
        </span>
        <span class="shrink-0 font-sans font-ui-regular text-meta/[1.4] text-metadata">
          {{ t(locale, "editorialDesk") }}
        </span>
      </NuxtLink>
    </template>

    <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'editorialDesk')">
      <NuxtLink
        v-for="item in links"
        :key="item.href"
        :to="item.href"
        :aria-current="item.href === activeNavId ? 'page' : undefined"
        :class="[
          'flex min-h-touch items-center gap-3 rounded-card px-2.5 py-2 font-sans text-interface leading-[1.4] no-underline transition-colors duration-fast ease-ink hover:no-underline',
          item.href === activeNavId
            ? 'bg-inset font-ui-semibold text-ink'
            : 'font-ui-regular text-secondary hover:text-ink',
        ]"
        @click="requestClose()"
      >
        <component :is="item.icon" :size="17" class="shrink-0 opacity-75" aria-hidden="true" />
        <span>{{ t(locale, item.key) }}</span>
      </NuxtLink>
    </nav>

    <template #footer>
      <div class="grid gap-2">
        <div class="flex items-center justify-between gap-2">
          <ThemeToggle class="size-touch md:size-touch" />
          <LocaleToggle class="min-h-touch px-2" />
        </div>
        <div class="-mx-2.5 grid gap-1">
          <a
            href="/"
            class="flex min-h-touch items-center gap-3 rounded-card px-2.5 py-2 font-sans font-ui-medium text-interface leading-[1.4] text-secondary no-underline transition-colors duration-fast ease-ink hover:bg-inset hover:text-ink hover:no-underline"
          >
            <Icon :icon="ExternalLink" :size="16" class="opacity-75" />
            <span>{{ t(locale, "viewSite") }}</span>
          </a>
          <Button
            variant="quiet"
            class="flex min-h-touch w-full justify-start gap-3 rounded-card px-2.5 py-2 text-start text-interface leading-[1.4] hover:bg-inset hover:no-underline"
            @click="requestClose(() => emit('signOut'))"
          >
            <Icon :icon="LogOut" :size="16" class="opacity-75" />
            <span>{{ t(locale, "signOut") }}</span>
          </Button>
        </div>
      </div>
    </template>
  </Dialog>

  <main
    id="main"
    class="flex-1 pt-(--top-gap) pb-14 md:pb-[72px] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))]"
    tabindex="-1"
  >
    <slot v-if="props.uncontained" />
    <div v-else class="min-w-0 max-w-[1200px] mx-auto">
      <slot />
    </div>
  </main>

  <footer
    class="pt-0 pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-theme ease-out"
  >
    <div
      class="min-w-0 max-w-[1200px] mx-auto border-t border-hairline flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4"
    >
      <p class="type-meta">
        <span>{{ site.title }}</span> · {{ t(locale, "editorialDesk") }}
        <span aria-hidden="true">/</span> {{ year }}
      </p>
      <a
        class="inline-flex items-center justify-center gap-1.5 min-h-[32px] p-0 border-0 bg-transparent text-secondary text-meta/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:text-ink hover:underline transition-colors duration-fast ease-ink"
        href="/"
      >
        {{ t(locale, "viewSite") }}
      </a>
    </div>
  </footer>
</template>
