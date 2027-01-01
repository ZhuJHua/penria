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
  X,
} from "@lucide/vue";
import { storeToRefs } from "pinia";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { t } from "#shared/i18n/admin";
import { Button, Icon, IconButton, LocaleToggle, ThemeToggle } from "~/components/ui";
import { useInkIndicator, useStickyHeaderMetrics } from "~/composables/useInkIndicator";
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
let pendingAfterClose: (() => void) | null = null;
let desktopQuery: MediaQueryList | null = null;

function flushPendingAfterClose(): boolean {
  const next = pendingAfterClose;
  pendingAfterClose = null;
  if (!next) return false;
  next();
  return true;
}

function requestClose(afterClose?: () => void) {
  if (afterClose) pendingAfterClose = afterClose;
  if (drawerOpen.value) {
    drawerOpen.value = false;
  } else {
    flushPendingAfterClose();
  }
}

function onCloseAutoFocus(event: Event) {
  if (flushPendingAfterClose()) {
    event.preventDefault();
  }
}

function isToastTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("[data-toast-viewport]"));
}

function onOutsideInteract(event: Event) {
  const originalTarget =
    "detail" in event &&
    event.detail &&
    typeof event.detail === "object" &&
    "originalEvent" in event.detail &&
    event.detail.originalEvent instanceof Event
      ? event.detail.originalEvent.target
      : event.target;
  if (isToastTarget(originalTarget) || isToastTarget(event.target)) {
    event.preventDefault();
  }
}

function onDesktopBreakpoint(event: MediaQueryListEvent) {
  if (event.matches && drawerOpen.value) {
    drawerOpen.value = false;
  }
}

watch(
  () => route.fullPath,
  () => {
    if (drawerOpen.value) {
      drawerOpen.value = false;
    }
  },
);

onMounted(() => {
  desktopQuery = window.matchMedia("(min-width: 1024px)");
  desktopQuery.addEventListener("change", onDesktopBreakpoint);
});

onBeforeUnmount(() => {
  pendingAfterClose = null;
  desktopQuery?.removeEventListener("change", onDesktopBreakpoint);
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
    class="sticky top-0 z-(--z-header) bg-paper supports-[backdrop-filter]:bg-paper/96 supports-[backdrop-filter]:backdrop-blur-[8px] border-b border-hairline pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div
      class="min-w-0 max-w-[1200px] mx-auto flex flex-nowrap items-center justify-between lg:justify-start gap-x-4 xl:gap-x-5 min-h-[54px] lg:min-h-14"
    >
      <NuxtLink
        to="/admin"
        class="min-w-0 flex-1 lg:flex-none lg:max-w-[170px] xl:max-w-[240px] min-h-11 lg:min-h-0 inline-flex items-center lg:items-baseline gap-x-2 no-underline hover:no-underline"
      >
        <span
          class="min-w-0 font-serif font-reading-bold text-[19px] md:text-[20px] leading-[1.15] tracking-[-0.02em] whitespace-nowrap truncate text-ink"
        >
          {{ site.title }}
        </span>
        <span
          class="hidden xl:inline shrink-0 font-sans font-ui-regular text-[13px]/[1.5] text-metadata tracking-[0.02em] whitespace-nowrap"
        >
          {{ t(locale, "editorialDesk") }}
        </span>
      </NuxtLink>

      <IconButton
        :label="t(locale, 'navMenu')"
        aria-haspopup="dialog"
        :aria-expanded="drawerOpen"
        aria-controls="admin-menu-drawer"
        class="lg:hidden -mr-2 size-11 md:w-11 md:min-h-11 shrink-0 rounded-lg active:bg-inset [&>svg]:size-[22px]"
        @click="drawerOpen = true"
      >
        <Menu :size="22" :stroke-width="1.75" aria-hidden="true" />
      </IconButton>

      <nav
        ref="navRef"
        class="group/nav relative isolate hidden lg:flex flex-1 min-w-0 min-h-14 flex-nowrap items-center gap-x-3.5 xl:gap-x-4"
        data-ink-group="admin-nav"
        :aria-label="t(locale, 'editorialDesk')"
      >
        <NuxtLink
          v-for="item in links"
          :key="item.href"
          :to="item.href"
          class="flex-none whitespace-nowrap inline-flex items-center justify-center min-h-14 p-0 border-0 text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1.5px_var(--ink)] group-data-[ink-ready]/nav:aria-[current]:shadow-none"
          :aria-current="item.href === activeNavId ? 'page' : undefined"
        >
          {{ t(locale, item.key) }}
        </NuxtLink>
      </nav>

      <div class="hidden lg:flex flex-none ml-auto items-center gap-x-2.5 xl:gap-x-3">
        <ThemeToggle />
        <LocaleToggle />
        <a
          class="inline-flex items-center justify-center gap-1.5 min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] whitespace-nowrap no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink"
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

  <DialogRoot v-model:open="drawerOpen">
    <DialogPortal>
      <DialogOverlay
        data-dialog-backdrop=""
        class="fixed inset-0 z-(--z-dialog) bg-(--scrim) backdrop-blur-[1px] data-[state=open]:animate-[ink-backdrop-in_var(--ink-fast)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-backdrop-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
      />
      <DialogContent
        id="admin-menu-drawer"
        :aria-describedby="undefined"
        class="fixed top-0 right-0 z-(--z-dialog) flex h-dvh w-[min(360px,86vw)] flex-col overflow-hidden border-s border-hairline bg-paper pl-6 pr-[max(24px,env(safe-area-inset-right))] pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))] text-ink shadow-(--popover-shadow) outline-none data-[state=open]:animate-[ink-drawer-in_var(--ink-page)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-drawer-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
        @close-auto-focus="onCloseAutoFocus"
        @pointer-down-outside="onOutsideInteract"
        @interact-outside="onOutsideInteract"
      >
        <DialogTitle class="sr-only">{{ t(locale, "navMenu") }}</DialogTitle>

        <header class="mb-4 flex shrink-0 items-center justify-between gap-4">
          <NuxtLink
            to="/admin"
            class="inline-flex min-h-11 min-w-0 items-baseline gap-2 no-underline hover:no-underline"
            @click="requestClose()"
          >
            <span
              class="truncate font-serif font-reading-semibold text-[20px] leading-none text-ink"
            >
              {{ site.title }}
            </span>
            <span class="shrink-0 font-sans font-ui-regular text-[13px]/[1.4] text-metadata">
              {{ t(locale, "editorialDesk") }}
            </span>
          </NuxtLink>
          <DialogClose as-child>
            <IconButton
              :label="t(locale, 'close')"
              class="-mr-2 size-11 md:w-11 md:min-h-11 shrink-0 rounded-lg text-metadata active:bg-inset [&>svg]:size-[22px]"
            >
              <X :size="22" :stroke-width="1.75" aria-hidden="true" />
            </IconButton>
          </DialogClose>
        </header>

        <div class="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
          <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'editorialDesk')">
            <NuxtLink
              v-for="item in links"
              :key="item.href"
              :to="item.href"
              :aria-current="item.href === activeNavId ? 'page' : undefined"
              :class="[
                'flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 font-sans text-[15px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
                item.href === activeNavId
                  ? 'bg-inset font-ui-semibold text-ink'
                  : 'font-ui-regular text-secondary hover:text-ink',
              ]"
              @click="requestClose()"
            >
              <component
                :is="item.icon"
                :size="17"
                class="shrink-0 opacity-75"
                aria-hidden="true"
              />
              <span>{{ t(locale, item.key) }}</span>
            </NuxtLink>
          </nav>
        </div>

        <footer class="shrink-0 border-t border-hairline pt-3 grid gap-2">
          <div class="flex items-center justify-between gap-2">
            <ThemeToggle class="size-11 md:size-11" />
            <LocaleToggle class="min-h-11 px-2" />
          </div>
          <div class="-mx-2.5 grid gap-1">
            <a
              href="/"
              class="flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 font-sans font-ui-medium text-[14.5px] leading-[1.4] text-secondary no-underline transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink hover:no-underline"
            >
              <Icon :icon="ExternalLink" :size="16" class="opacity-75" />
              <span>{{ t(locale, "viewSite") }}</span>
            </a>
            <Button
              variant="quiet"
              class="flex min-h-11 w-full justify-start gap-3 rounded-lg px-2.5 py-2 text-start text-[14.5px] leading-[1.4] hover:bg-inset hover:no-underline"
              @click="requestClose(() => emit('signOut'))"
            >
              <Icon :icon="LogOut" :size="16" class="opacity-75" />
              <span>{{ t(locale, "signOut") }}</span>
            </Button>
          </div>
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>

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
    class="pt-0 pb-[calc(36px+env(safe-area-inset-bottom))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] transition-colors duration-180 ease-out"
  >
    <div
      class="min-w-0 max-w-[1200px] mx-auto border-t border-hairline flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4"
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
