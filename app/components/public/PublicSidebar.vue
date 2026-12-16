<script setup lang="ts">
import { Archive, BookOpen, Sparkles } from "lucide-vue-next";
import {
  formatIsoDate,
  formatRelativeActivity,
  formatRunningDays,
  type Locale,
  t,
  tf,
} from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import SiteCaption from "~/components/public/SiteCaption.vue";

const COMPACT_TAG_LIMIT = 8;

const props = defineProps<{
  site: PublicSiteSummary;
  navigation: PublicNavigation;
  sidebar: PublicSidebarSummary;
  locale: Locale;
  theme: ThemePreference;
}>();

const emit = defineEmits<{
  openSearch: [];
  cycleTheme: [];
  toggleLocale: [];
}>();

const route = useRoute();
const now = useState("penria:sidebar:now", () => new Date());
const tagsExpanded = ref(false);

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

const visibleTags = computed(() =>
  tagsExpanded.value ? nonEmptyTags.value : nonEmptyTags.value.slice(0, COMPACT_TAG_LIMIT),
);

const hasMoreTags = computed(() => nonEmptyTags.value.length > COMPACT_TAG_LIMIT);

const runningDays = computed(() =>
  props.site.startedAt ? formatRunningDays(props.site.startedAt, props.locale, now.value) : null,
);

const lastActivity = computed(() =>
  props.sidebar.stats.latestActivityAt
    ? formatRelativeActivity(props.sidebar.stats.latestActivityAt, props.locale, now.value)
    : null,
);

const colophonLine = computed(() => {
  const parts: string[] = [];
  if (runningDays.value) {
    parts.push(tf(props.locale, "siteInfoRunningSince", { duration: runningDays.value }));
  }
  if (lastActivity.value) {
    parts.push(tf(props.locale, "siteInfoUpdatedAgo", { ago: lastActivity.value }));
  }
  return parts.join(" · ");
});
</script>

<template>
  <aside
    class="hidden min-w-0 lg:sticky lg:top-10 lg:block lg:max-h-[calc(100dvh-64px)] lg:overflow-y-auto lg:overscroll-contain lg:py-0.5 lg:no-scrollbar"
    :aria-label="t(locale, 'bookmarkIndex')"
  >
    <div class="flex flex-col gap-6">
      <header>
        <NuxtLink
          to="/"
          class="font-serif font-reading-semibold text-[24px] leading-none tracking-tight text-ink no-underline transition-opacity duration-160 ease-ink hover:opacity-80 hover:no-underline"
        >
          {{ site.title }}
        </NuxtLink>
        <SiteCaption :site="site" :locale="locale" class="mt-2.5" />
      </header>

      <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
        <NuxtLink
          v-for="item in primaryItems"
          :key="item.href"
          :to="item.href"
          :aria-current="item.active ? 'page' : undefined"
          :class="[
            'flex min-h-[38px] items-center justify-between rounded-lg px-2.5 py-2 font-sans text-[13.5px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
            item.active
              ? 'bg-inset font-ui-semibold text-ink'
              : 'font-ui-regular text-secondary hover:bg-inset/60 hover:text-ink',
          ]"
        >
          <span class="inline-flex min-w-0 items-center gap-2.5">
            <component
              :is="item.icon"
              :size="15"
              :stroke-width="1.65"
              class="shrink-0 opacity-75"
              aria-hidden="true"
            />
            <span class="truncate">{{ item.label }}</span>
          </span>
          <span v-if="item.count" class="text-[11.5px] text-sand-9 tabular-nums">
            {{ item.count }}
          </span>
        </NuxtLink>
      </nav>

      <section v-if="hasCategories">
        <h2
          class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-sand-10"
        >
          {{ t(locale, "navCategories") }}
        </h2>
        <CategoryTree :nodes="sidebar.categoryTree" hide-empty compact />
      </section>

      <section v-if="visibleTags.length > 0">
        <div class="mb-2 flex items-baseline justify-between gap-3">
          <h2
            class="font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-sand-10"
          >
            {{ t(locale, "popularTagsHeading") }}
          </h2>
          <button
            v-if="hasMoreTags"
            type="button"
            class="flex-none border-0 bg-transparent p-0 font-sans font-ui-regular text-[11.5px] leading-[1.4] text-sand-9 transition-colors duration-160 ease-ink hover:text-ink"
            @click="tagsExpanded = !tagsExpanded"
          >
            {{
              tagsExpanded
                ? t(locale, "collapseTags")
                : tf(locale, "allTagsLink", { count: nonEmptyTags.length })
            }}
          </button>
        </div>
        <div class="flex flex-wrap gap-x-3 gap-y-1">
          <NuxtLink
            v-for="tag in visibleTags"
            :key="tag.id"
            class="font-sans font-ui-regular text-[12.5px] leading-[1.75] text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink"
            :to="`/tags/${encodeURIComponent(tag.slug)}`"
          >
            #{{ tag.name }}
          </NuxtLink>
        </div>
      </section>

      <section class="grid gap-3.5 border-t border-hairline pt-4">
        <div class="font-sans font-ui-regular text-[12px] leading-[1.6] text-metadata tabular-nums">
          <div>
            {{
              tf(locale, "siteInfoSummaryCounts", {
                posts: sidebar.stats.totalPosts,
                comments: sidebar.stats.totalComments,
              })
            }}
          </div>
          <div
            v-if="colophonLine"
            class="mt-0.5 text-[11.5px] text-sand-9"
            :title="
              sidebar.stats.latestActivityAt
                ? formatIsoDate(sidebar.stats.latestActivityAt)
                : undefined
            "
          >
            {{ colophonLine }}
          </div>
        </div>

        <nav
          v-if="navigation.pages.length > 0"
          class="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-sans text-[12.5px] leading-[1.6]"
          :aria-label="t(locale, 'navPages')"
        >
          <template v-for="(pg, index) in navigation.pages" :key="pg.slug">
            <span v-if="index > 0" class="text-sand-9" aria-hidden="true">·</span>
            <NuxtLink
              :to="`/${pg.slug}`"
              :aria-current="normalizedPath === `/${pg.slug}` ? 'page' : undefined"
              :class="[
                'no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline',
                normalizedPath === `/${pg.slug}`
                  ? 'font-ui-semibold text-ink'
                  : 'font-ui-regular text-secondary',
              ]"
            >
              {{ pg.title }}
            </NuxtLink>
          </template>
        </nav>

        <PublicUtilityDock
          :locale="locale"
          :theme="theme"
          @open-search="emit('openSearch')"
          @cycle-theme="emit('cycleTheme')"
          @toggle-locale="emit('toggleLocale')"
        />
      </section>
    </div>
  </aside>
</template>
