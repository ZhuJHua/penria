<script setup lang="ts">
import { Archive, BookOpen, FileText, Sparkles, X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import { type Locale, t } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import IconButton from "~/components/ui/IconButton.vue";

const props = withDefaults(
  defineProps<{
    open: boolean;
    site: PublicSiteSummary;
    navigation: PublicNavigation;
    sidebar: PublicSidebarSummary;
    locale: Locale;
    theme: ThemePreference;
    isError?: boolean;
  }>(),
  {
    isError: false,
  },
);

const emit = defineEmits<{
  close: [];
  openSearch: [];
  toggleLocale: [];
}>();

const route = useRoute();
let pendingAfterClose: (() => void) | null = null;
let desktopQuery: MediaQueryList | null = null;

const isOpen = computed({
  get: () => props.open,
  set: (next: boolean) => {
    if (!next && props.open) {
      emit("close");
    }
  },
});

function flushPendingAfterClose(): boolean {
  const next = pendingAfterClose;
  pendingAfterClose = null;
  if (!next) return false;
  next();
  return true;
}

function requestClose(afterClose?: () => void) {
  if (afterClose) pendingAfterClose = afterClose;
  if (props.open) {
    emit("close");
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
  if (event.matches && !props.isError && props.open) {
    emit("close");
  }
}

watch(
  () => route.fullPath,
  () => {
    if (props.open) {
      emit("close");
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

const normalizedPath = computed(() => route.path.replace(/\/$/, "") || "/");

const primaryItems = computed(() => [
  {
    href: "/",
    label: t(props.locale, "navArticles"),
    icon: BookOpen,
    count: props.sidebar.stats.totalPosts > 0 ? String(props.sidebar.stats.totalPosts) : "",
    active:
      normalizedPath.value === "/" ||
      normalizedPath.value.startsWith("/posts/") ||
      normalizedPath.value.startsWith("/categories/") ||
      normalizedPath.value.startsWith("/tags/"),
    exact: normalizedPath.value === "/",
  },
  ...(props.navigation.moments
    ? [
        {
          href: "/moments",
          label: t(props.locale, "navMoments"),
          icon: Sparkles,
          count: "",
          active: normalizedPath.value === "/moments",
          exact: normalizedPath.value === "/moments",
        },
      ]
    : []),
  {
    href: "/archives",
    label: t(props.locale, "navArchive"),
    icon: Archive,
    count: "",
    active: normalizedPath.value === "/archives",
    exact: normalizedPath.value === "/archives",
  },
]);

const hasCategories = computed(() =>
  props.sidebar.categoryTree.some((node) => node.totalPostCount > 0),
);

const nonEmptyTags = computed(() =>
  props.sidebar.tags
    .filter((tag) => tag.postCount > 0)
    .sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name, props.locale)),
);

function handleOpenSearch() {
  requestClose(() => emit("openSearch"));
}

defineExpose({ closeAndRun: requestClose });
</script>

<template>
  <DialogRoot v-model:open="isOpen">
    <DialogPortal>
      <DialogOverlay
        data-dialog-backdrop=""
        class="fixed inset-0 z-(--z-dialog) bg-(--scrim) backdrop-blur-[1px] data-[state=open]:animate-[ink-backdrop-in_var(--ink-fast)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-backdrop-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
      />
      <DialogContent
        id="public-menu-drawer"
        :aria-describedby="undefined"
        class="fixed top-0 right-0 z-(--z-dialog) flex h-dvh w-[min(360px,86vw)] flex-col overflow-hidden border-s border-hairline bg-paper pl-6 pr-[max(24px,env(safe-area-inset-right))] pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))] text-ink shadow-(--popover-shadow) outline-none data-[state=open]:animate-[ink-drawer-in_var(--ink-page)_var(--ink-ease)_both] data-[state=closed]:animate-[ink-drawer-out_var(--ink-fast)_var(--ink-exit)_both] motion-reduce:animate-none"
        @close-auto-focus="onCloseAutoFocus"
        @pointer-down-outside="onOutsideInteract"
        @interact-outside="onOutsideInteract"
      >
        <DialogTitle class="sr-only">{{ t(locale, "navMenu") }}</DialogTitle>

        <header class="mb-4 flex shrink-0 items-center justify-between gap-4">
          <NuxtLink
            to="/"
            class="inline-flex min-h-11 min-w-0 items-center font-serif font-reading-semibold text-[20px] leading-none text-ink no-underline hover:no-underline"
            @click="requestClose()"
          >
            <span class="min-w-0 truncate">{{ site.title }}</span>
          </NuxtLink>
          <DialogClose as-child>
            <IconButton
              :label="t(locale, 'close')"
              class="-mr-2 size-11 md:w-11 md:min-h-11 shrink-0 text-metadata [&>svg]:size-[22px]"
            >
              <X :size="22" :stroke-width="1.75" aria-hidden="true" />
            </IconButton>
          </DialogClose>
        </header>

        <div class="-mx-3.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pt-1 pb-4">
          <div class="grid gap-6">
            <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
              <NuxtLink
                v-for="item in primaryItems"
                :key="item.href"
                :to="item.href"
                :aria-current="item.exact ? 'page' : undefined"
                :class="[
                  'flex min-h-11 items-center justify-between rounded-lg px-2.5 py-2 font-sans text-[15px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
                  item.active
                    ? 'bg-inset font-ui-semibold text-ink'
                    : 'font-ui-regular text-secondary hover:text-ink',
                ]"
                @click="requestClose()"
              >
                <span class="inline-flex min-w-0 items-center gap-3">
                  <component
                    :is="item.icon"
                    :size="17"
                    class="shrink-0 opacity-75"
                    aria-hidden="true"
                  />
                  <span>{{ item.label }}</span>
                </span>
                <span v-if="item.count" class="text-[12.5px] text-metadata tabular-nums">
                  {{ item.count }}
                </span>
              </NuxtLink>
            </nav>

            <section v-if="navigation.pages.length > 0" class="grid gap-1">
              <h2
                class="mb-1 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-metadata"
              >
                {{ t(locale, "navPages") }}
              </h2>
              <div class="-mx-2.5 grid gap-1">
                <NuxtLink
                  v-for="pg in navigation.pages"
                  :key="pg.slug"
                  :to="`/${pg.slug}`"
                  :aria-current="normalizedPath === `/${pg.slug}` ? 'page' : undefined"
                  :class="[
                    'flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 font-sans text-[14.5px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
                    normalizedPath === `/${pg.slug}`
                      ? 'bg-inset font-ui-semibold text-ink'
                      : 'font-ui-regular text-secondary hover:text-ink',
                  ]"
                  @click="requestClose()"
                >
                  <FileText :size="16" class="shrink-0 opacity-65" aria-hidden="true" />
                  <span class="truncate">{{ pg.title }}</span>
                </NuxtLink>
              </div>
            </section>

            <section v-if="hasCategories" class="border-t border-hairline pt-5">
              <h2
                class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-metadata"
              >
                {{ t(locale, "navCategories") }}
              </h2>
              <CategoryTree :nodes="sidebar.categoryTree" hide-empty @navigate="requestClose()" />
            </section>

            <section v-if="nonEmptyTags.length > 0">
              <h2
                class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-metadata"
              >
                {{ t(locale, "popularTagsHeading") }}
              </h2>
              <div class="flex flex-wrap gap-x-3 gap-y-1.5">
                <NuxtLink
                  v-for="tag in nonEmptyTags"
                  :key="tag.id"
                  :to="`/tags/${encodeURIComponent(tag.slug)}`"
                  :aria-current="
                    normalizedPath === `/tags/${encodeURIComponent(tag.slug)}` ? 'page' : undefined
                  "
                  class="-mx-1.5 px-1.5 py-1.5 font-sans font-ui-regular text-[13.5px] leading-[1.75] text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:underline-offset-4"
                  @click="requestClose()"
                >
                  #{{ tag.name }}
                </NuxtLink>
              </div>
            </section>
          </div>
        </div>

        <footer class="shrink-0 border-t border-hairline pt-3">
          <PublicUtilityDock
            :locale="locale"
            :theme="theme"
            size="touch"
            @open-search="handleOpenSearch"
            @toggle-locale="emit('toggleLocale')"
            @navigate="requestClose()"
          />
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
