<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { Archive, BookOpen, FileText, Sparkles, X } from "@lucide/vue";
import { type Locale, t } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";

const EXIT_FALLBACK_MS = 220;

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
const { prefetchLink } = usePublicPrefetch();
const dialogRef = ref<HTMLDialogElement | null>(null);
const visible = ref(false);
const hasOpened = ref(props.open);

let closeTimer: ReturnType<typeof setTimeout> | null = null;
let pendingAfterClose: (() => void) | null = null;
let desktopMediaQuery: MediaQueryList | null = null;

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

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clearCloseTimer() {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function finishClose() {
  clearCloseTimer();
  visible.value = false;
  const dialog = dialogRef.value;
  if (dialog?.open) dialog.close();
  if (props.open) emit("close");
  const next = pendingAfterClose;
  pendingAfterClose = null;
  if (next) next();
}

function requestClose(afterClose?: () => void) {
  if (afterClose) pendingAfterClose = afterClose;
  const dialog = dialogRef.value;
  if (!dialog?.open || !visible.value || prefersReducedMotion()) {
    finishClose();
    return;
  }
  visible.value = false;
  clearCloseTimer();
  closeTimer = setTimeout(finishClose, EXIT_FALLBACK_MS);
}

function openDrawer() {
  clearCloseTimer();
  pendingAfterClose = null;
  const dialog = dialogRef.value;
  if (!dialog) return;
  if (!dialog.open) dialog.showModal();
  if (prefersReducedMotion()) {
    visible.value = true;
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (props.open && dialog.open) visible.value = true;
    });
  });
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      hasOpened.value = true;
      openDrawer();
    } else if (dialogRef.value?.open) {
      requestClose();
    }
  },
);

watch(
  () => route.fullPath,
  () => {
    if (props.open || dialogRef.value?.open) finishClose();
  },
);

function onTransitionEnd(event: TransitionEvent) {
  if (event.target !== dialogRef.value || event.propertyName !== "transform") return;
  if (!visible.value && dialogRef.value?.open) finishClose();
}

function onDialogClose() {
  clearCloseTimer();
  visible.value = false;
  if (props.open) emit("close");
}

function onBackdropClick(event: MouseEvent) {
  const dialog = dialogRef.value;
  if (!dialog || event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  const outside =
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom;
  if (outside) requestClose();
}

function handleOpenSearch() {
  requestClose(() => emit("openSearch"));
}

function onDesktopBreakpoint(event: MediaQueryListEvent) {
  if (!props.isError && event.matches && (props.open || dialogRef.value?.open)) finishClose();
}

onMounted(() => {
  desktopMediaQuery = window.matchMedia("(min-width: 1024px)");
  desktopMediaQuery.addEventListener("change", onDesktopBreakpoint);
});

onBeforeUnmount(() => {
  clearCloseTimer();
  desktopMediaQuery?.removeEventListener("change", onDesktopBreakpoint);
});

defineExpose({ closeAndRun: requestClose });
</script>

<template>
  <dialog
    id="public-menu-drawer"
    ref="dialogRef"
    class="menu-drawer"
    :data-visible="visible ? '' : undefined"
    :aria-label="t(locale, 'navMenu')"
    @cancel.prevent="requestClose()"
    @close="onDialogClose"
    @click="onBackdropClick"
    @keydown.esc.prevent="requestClose()"
    @transitionend="onTransitionEnd"
  >
    <div
      class="flex h-full flex-col pl-6 pr-[max(24px,env(safe-area-inset-right))] pt-[calc(14px+env(safe-area-inset-top))] pb-[calc(20px+env(safe-area-inset-bottom))]"
    >
      <header class="mb-4 flex shrink-0 items-center justify-between gap-4">
        <NuxtLink
          v-foresight="prefetchLink('/')"
          to="/"
          class="inline-flex min-h-11 min-w-0 items-center font-serif font-reading-semibold text-[20px] leading-none text-ink no-underline hover:no-underline"
          @click="requestClose()"
        >
          <span class="min-w-0 truncate">{{ site.title }}</span>
        </NuxtLink>
        <button
          type="button"
          class="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-metadata transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink active:bg-inset"
          :aria-label="t(locale, 'close')"
          @click="requestClose()"
        >
          <X :size="22" :stroke-width="1.75" aria-hidden="true" />
        </button>
      </header>

      <div class="-mx-3.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pt-1 pb-4">
        <div v-if="hasOpened" class="grid gap-6">
          <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
            <NuxtLink
              v-for="item in primaryItems"
              :key="item.href"
              v-foresight="prefetchLink(item.href)"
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
                v-foresight="prefetchLink(`/${pg.slug}`)"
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
                v-foresight="prefetchLink(`/tags/${encodeURIComponent(tag.slug)}`, 4)"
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
    </div>
  </dialog>
</template>
