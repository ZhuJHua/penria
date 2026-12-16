<script setup lang="ts">
import { Archive, BookOpen, FileText, Sparkles, X } from "lucide-vue-next";
import { type Locale, t, tf } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";

const props = defineProps<{
  open: boolean;
  site: PublicSiteSummary;
  navigation: PublicNavigation;
  sidebar: PublicSidebarSummary;
  locale: Locale;
  theme: ThemePreference;
}>();

const emit = defineEmits<{
  close: [];
  openSearch: [];
  cycleTheme: [];
  toggleLocale: [];
}>();

const route = useRoute();
const dialogRef = ref<HTMLDialogElement | null>(null);
const year = new Date().getFullYear();

const normalizedPath = computed(() => route.path.replace(/\/$/, "") || "/");

const primaryItems = computed(() => [
  {
    href: "/",
    label: t(props.locale, "navArticles"),
    icon: BookOpen,
    count: props.sidebar.stats.totalPosts > 0 ? String(props.sidebar.stats.totalPosts) : "",
    active:
      normalizedPath.value === "/" ||
      normalizedPath.value.startsWith("/categories/") ||
      normalizedPath.value.startsWith("/tags/"),
  },
  ...(props.navigation.moments
    ? [
        {
          href: "/moments",
          label: t(props.locale, "navMoments"),
          icon: Sparkles,
          count: "",
          active: normalizedPath.value === "/moments",
        },
      ]
    : []),
  {
    href: "/archives",
    label: t(props.locale, "navArchive"),
    icon: Archive,
    count: "",
    active: normalizedPath.value === "/archives",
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

watch(
  () => props.open,
  (isOpen) => {
    const dialog = dialogRef.value;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  },
);

watch(
  () => route.fullPath,
  () => {
    if (props.open) emit("close");
  },
);

function onDialogClose() {
  if (props.open) emit("close");
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogRef.value) emit("close");
}

function handleOpenSearch() {
  emit("close");
  emit("openSearch");
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="dialog fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-paper p-0 text-ink"
    :aria-label="t(locale, 'navMenu')"
    @close="onDialogClose"
    @click="onBackdropClick"
    @keydown.esc.prevent="emit('close')"
  >
    <div
      class="mx-auto flex min-h-dvh w-full max-w-[540px] flex-col justify-between px-6 pt-5 pb-[calc(28px+env(safe-area-inset-bottom))]"
    >
      <div class="grid gap-6">
        <header class="flex items-center justify-between gap-4">
          <NuxtLink
            to="/"
            class="font-serif font-reading-semibold text-[21px] leading-none text-ink no-underline hover:no-underline"
            @click="emit('close')"
          >
            {{ site.title }}
          </NuxtLink>
          <button
            type="button"
            class="inline-flex size-9 items-center justify-center rounded-md text-metadata transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink"
            :aria-label="t(locale, 'close')"
            @click="emit('close')"
          >
            <X :size="17" :stroke-width="1.65" aria-hidden="true" />
          </button>
        </header>

        <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
          <NuxtLink
            v-for="item in primaryItems"
            :key="item.href"
            :to="item.href"
            :aria-current="item.active ? 'page' : undefined"
            :class="[
              'flex min-h-[42px] items-center justify-between rounded-lg px-2.5 py-2 font-sans text-[14.5px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
              item.active
                ? 'bg-inset font-ui-semibold text-ink'
                : 'font-ui-regular text-secondary hover:bg-inset/60 hover:text-ink',
            ]"
            @click="emit('close')"
          >
            <span class="inline-flex min-w-0 items-center gap-2.5">
              <component
                :is="item.icon"
                :size="16"
                :stroke-width="1.65"
                class="shrink-0 opacity-75"
                aria-hidden="true"
              />
              <span>{{ item.label }}</span>
            </span>
            <span v-if="item.count" class="text-[12px] text-sand-9 tabular-nums">
              {{ item.count }}
            </span>
          </NuxtLink>
        </nav>

        <section v-if="navigation.pages.length > 0" class="grid gap-1">
          <h2
            class="mb-1 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-sand-10"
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
                'flex min-h-[40px] items-center gap-2.5 rounded-lg px-2.5 py-2 font-sans text-[14px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
                normalizedPath === `/${pg.slug}`
                  ? 'bg-inset font-ui-semibold text-ink'
                  : 'font-ui-regular text-secondary hover:bg-inset/60 hover:text-ink',
              ]"
              @click="emit('close')"
            >
              <FileText
                :size="15"
                :stroke-width="1.65"
                class="shrink-0 opacity-65"
                aria-hidden="true"
              />
              <span class="truncate">{{ pg.title }}</span>
            </NuxtLink>
          </div>
        </section>

        <section v-if="hasCategories" class="border-t border-hairline pt-5 lg:hidden">
          <h2
            class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-sand-10"
          >
            {{ t(locale, "navCategories") }}
          </h2>
          <CategoryTree :nodes="sidebar.categoryTree" hide-empty compact />
        </section>

        <section v-if="nonEmptyTags.length > 0" class="lg:hidden">
          <h2
            class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-sand-10"
          >
            {{ t(locale, "popularTagsHeading") }}
          </h2>
          <div class="flex flex-wrap gap-x-3 gap-y-1">
            <NuxtLink
              v-for="tag in nonEmptyTags"
              :key="tag.id"
              :to="`/tags/${encodeURIComponent(tag.slug)}`"
              class="font-sans font-ui-regular text-[13px] leading-[1.75] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink"
              @click="emit('close')"
            >
              #{{ tag.name }}
            </NuxtLink>
          </div>
        </section>
      </div>

      <footer class="mt-8 flex items-center justify-between gap-4 border-t border-hairline pt-4">
        <PublicUtilityDock
          :locale="locale"
          :theme="theme"
          @open-search="handleOpenSearch"
          @cycle-theme="emit('cycleTheme')"
          @toggle-locale="emit('toggleLocale')"
        />
        <span class="font-sans text-[12px] text-sand-9 tabular-nums">
          {{
            tf(locale, "siteInfoSummaryCounts", {
              posts: sidebar.stats.totalPosts,
              comments: sidebar.stats.totalComments,
            })
          }}
          · {{ year }}
        </span>
      </footer>
    </div>
  </dialog>
</template>
