<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { Archive, ArrowUpRight, BookOpen, Sparkles } from "@lucide/vue";
import { storeToRefs } from "pinia";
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
import MotifSeal from "~/components/public/motif/MotifSeal.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import SiteCaption from "~/components/public/SiteCaption.vue";
import { useSiteStore } from "~/stores/site";

const COMPACT_TAG_LIMIT = 8;

const props = withDefaults(
  defineProps<{
    site: PublicSiteSummary;
    navigation: PublicNavigation;
    sidebar: PublicSidebarSummary;
    locale: Locale;
    theme: ThemePreference;
    hasToc?: boolean;
  }>(),
  {
    hasToc: false,
  },
);

const emit = defineEmits<{
  openSearch: [];
  toggleLocale: [];
}>();

const route = useRoute();
const siteStore = useSiteStore();
const { prefetchLink } = usePublicPrefetch();
siteStore.ensureReferenceTime();
const { referenceTime, effectiveMotif, motifGreeting, motifGreetingDismissed } =
  storeToRefs(siteStore);
const tagsExpanded = ref(false);
const mode = ref<"toc" | "nav">(props.hasToc ? "toc" : "nav");
const tocNavRef = ref<HTMLElement | null>(null);

watch(
  [() => route.path, () => props.hasToc],
  ([, nextHasToc]) => {
    mode.value = nextHasToc ? "toc" : "nav";
  },
  { flush: "sync" },
);

const showToc = computed(() => props.hasToc && mode.value === "toc");

watch(showToc, async (visible) => {
  if (!import.meta.client || !visible) return;
  await nextTick();
  const scroller = tocNavRef.value;
  const active = scroller?.querySelector<HTMLElement>('[aria-current="location"]');
  if (!scroller || !active) return;
  const scrollerRect = scroller.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const pad = 24;
  if (activeRect.top < scrollerRect.top + pad) {
    scroller.scrollTop -= scrollerRect.top + pad - activeRect.top;
  } else if (activeRect.bottom > scrollerRect.bottom - pad) {
    scroller.scrollTop += activeRect.bottom - (scrollerRect.bottom - pad);
  }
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

const visibleTags = computed(() =>
  tagsExpanded.value ? nonEmptyTags.value : nonEmptyTags.value.slice(0, COMPACT_TAG_LIMIT),
);

const hasMoreTags = computed(() => nonEmptyTags.value.length > COMPACT_TAG_LIMIT);

const runningDays = computed(() =>
  props.site.startedAt
    ? formatRunningDays(props.site.startedAt, props.locale, referenceTime.value ?? undefined)
    : null,
);

const lastActivity = computed(() =>
  props.sidebar.stats.latestActivityAt
    ? formatRelativeActivity(
        props.sidebar.stats.latestActivityAt,
        props.locale,
        referenceTime.value ?? undefined,
      )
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

const modeBtnClass =
  "relative -mb-px border-b-[1.5px] pb-2 font-sans text-[12.5px] leading-none transition-colors duration-160 ease-ink";
</script>

<template>
  <aside
    :class="[
      'vt-rail hidden min-w-0 lg:sticky lg:top-12 lg:-mx-3.5 lg:max-h-[calc(100dvh-72px)] lg:overflow-y-auto lg:overscroll-contain lg:px-3.5 lg:py-1',
      showToc ? 'lg:flex lg:flex-col lg:gap-5' : 'lg:block',
    ]"
    :aria-label="showToc ? t(locale, 'tocTitle') : t(locale, 'bookmarkIndex')"
  >
    <div :class="showToc ? 'flex min-h-0 flex-1 flex-col gap-5' : 'flex flex-col gap-6'">
      <header class="shrink-0">
        <div class="flex min-w-0 items-center gap-1.5">
          <NuxtLink
            v-foresight="prefetchLink('/')"
            to="/"
            class="block min-w-0 font-serif font-reading-semibold text-[24px] leading-none tracking-tight text-ink no-underline [overflow-wrap:anywhere] transition-opacity duration-160 ease-ink hover:opacity-80 hover:no-underline"
          >
            {{ site.title }}
          </NuxtLink>
          <MotifSeal
            v-if="effectiveMotif"
            :motif="effectiveMotif"
            :locale="locale"
            :greeting="motifGreeting"
          />
        </div>
        <div
          v-if="effectiveMotif && !showToc && motifGreeting && !motifGreetingDismissed"
          class="mt-2.5 flex items-baseline justify-between gap-2 border-l-[1.5px] border-(--motif-primary,var(--hairline)) py-0.5 pl-2.5 font-serif text-[12.5px] leading-relaxed text-secondary"
        >
          <span class="min-w-0 [overflow-wrap:anywhere]">{{ motifGreeting }}</span>
          <button
            type="button"
            class="shrink-0 cursor-pointer px-1 text-xs leading-none text-metadata opacity-55 transition-opacity duration-160 hover:opacity-100"
            :aria-label="t(locale, 'motifDismissGreeting')"
            :title="t(locale, 'motifDismissGreeting')"
            @click="motifGreetingDismissed = true"
          >
            ×
          </button>
        </div>
        <SiteCaption :site="site" :locale="locale" class="mt-2.5" />
      </header>

      <div v-if="hasToc" class="flex shrink-0 items-center gap-5 border-b border-hairline">
        <button
          type="button"
          :aria-pressed="showToc"
          :class="[
            modeBtnClass,
            showToc
              ? 'border-ink font-ui-semibold text-ink'
              : 'border-transparent font-ui-regular text-metadata hover:text-ink',
          ]"
          @click="mode = 'toc'"
        >
          {{ t(locale, "tocTitle") }}
        </button>
        <button
          type="button"
          :aria-pressed="!showToc"
          :class="[
            modeBtnClass,
            !showToc
              ? 'border-ink font-ui-semibold text-ink'
              : 'border-transparent font-ui-regular text-metadata hover:text-ink',
          ]"
          @click="mode = 'nav'"
        >
          {{ t(locale, "siteNavigation") }}
        </button>
      </div>

      <nav
        v-if="showToc"
        ref="tocNavRef"
        data-sidebar-toc-scroll
        class="-ml-1.5 min-h-[160px] flex-1 overflow-y-auto overscroll-contain pr-1 pl-1.5 font-sans font-ui-regular text-[13.5px] leading-[1.55]"
        :aria-label="t(locale, 'tocTitle')"
      >
        <slot name="toc" />
      </nav>

      <template v-else>
        <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
          <NuxtLink
            v-for="item in primaryItems"
            :key="item.href"
            v-foresight="prefetchLink(item.href)"
            :to="item.href"
            :aria-current="item.exact ? 'page' : undefined"
            :class="[
              'flex min-h-[38px] items-center justify-between rounded-lg px-2.5 py-2 font-sans text-[13.5px] leading-[1.4] no-underline transition-colors duration-160 ease-ink hover:no-underline',
              item.active
                ? 'bg-inset font-ui-semibold text-ink'
                : 'font-ui-regular text-secondary hover:text-ink',
            ]"
          >
            <span class="inline-flex min-w-0 items-center gap-2.5">
              <component
                :is="item.icon"
                :size="15"
                class="shrink-0 opacity-75"
                aria-hidden="true"
              />
              <span class="truncate">{{ item.label }}</span>
            </span>
            <span v-if="item.count" class="text-[11.5px] text-metadata tabular-nums">
              {{ item.count }}
            </span>
          </NuxtLink>
        </nav>

        <section v-if="hasCategories">
          <h2
            class="mb-2 font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-metadata"
          >
            {{ t(locale, "navCategories") }}
          </h2>
          <CategoryTree :nodes="sidebar.categoryTree" hide-empty compact />
        </section>

        <section v-if="visibleTags.length > 0">
          <div class="mb-2 flex items-baseline justify-between gap-3">
            <h2
              class="font-sans font-ui-medium text-[11.5px] leading-[1.4] tracking-[0.04em] text-metadata"
            >
              {{ t(locale, "popularTagsHeading") }}
            </h2>
            <button
              v-if="hasMoreTags"
              type="button"
              class="flex-none border-0 bg-transparent p-0 font-sans font-ui-regular text-[11.5px] leading-[1.4] text-metadata transition-colors duration-160 ease-ink hover:text-ink"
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
              v-foresight="prefetchLink(`/tags/${encodeURIComponent(tag.slug)}`, 4)"
              :aria-current="
                normalizedPath === `/tags/${encodeURIComponent(tag.slug)}` ? 'page' : undefined
              "
              class="font-sans font-ui-regular text-[12.5px] leading-[1.75] text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:underline-offset-4"
              :to="`/tags/${encodeURIComponent(tag.slug)}`"
            >
              #{{ tag.name }}
            </NuxtLink>
          </div>
        </section>
      </template>

      <section class="grid shrink-0 gap-3.5 border-t border-hairline pt-4">
        <template v-if="!showToc">
          <div
            class="font-sans font-ui-regular text-[12px] leading-[1.6] text-metadata tabular-nums"
          >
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
              class="mt-0.5 text-[11.5px] text-metadata"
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
                v-foresight="prefetchLink(`/${pg.slug}`, 4)"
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
        </template>

        <PublicUtilityDock
          :locale="locale"
          :theme="theme"
          @open-search="emit('openSearch')"
          @toggle-locale="emit('toggleLocale')"
        />

        <div
          class="grid gap-1 pt-0.5 font-sans font-ui-regular text-[11.5px] leading-[1.55] text-metadata tabular-nums"
        >
          <a
            class="inline-flex w-fit items-center gap-1 whitespace-nowrap text-metadata no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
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
            class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 [&_a]:whitespace-nowrap [&_a]:text-inherit [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-160 [&_a]:ease-ink [&_a:hover]:text-ink [&_a:hover]:underline [&_img]:inline-block [&_img]:max-h-3.5 [&_img]:w-auto [&_img]:align-[-2px]"
            v-html="site.footerHtml"
          />
        </div>
      </section>
    </div>
  </aside>
</template>
