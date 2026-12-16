<script setup lang="ts">
import {
  formatIsoDate,
  formatRelativeActivity,
  formatRunningDays,
  type Locale,
  t,
  tf,
} from "#shared/i18n";
import type { CategoryTreeNode, TagWithCount } from "#shared/lib/reader-types";
import CategoryTree from "~/components/public/CategoryTree.vue";

export interface SiteInfoStats {
  totalPosts: number;
  totalComments: number;
  startedAt: string;
  latestActivityAt: string | null;
}

const COMPACT_TAG_LIMIT = 8;

const props = defineProps<{
  locale: Locale;
  categoryTree: readonly CategoryTreeNode[];
  tags: readonly TagWithCount[];
  compact?: boolean;
  mobile?: boolean;
  stats?: SiteInfoStats;
}>();

const now = useState("penria:bookmarks:now", () => new Date());

const nonEmptyTags = computed(() =>
  props.compact ? props.tags.filter((tag) => tag.postCount > 0) : props.tags,
);

const visibleTags = computed(() =>
  props.compact
    ? [...nonEmptyTags.value]
        .sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name, props.locale))
        .slice(0, COMPACT_TAG_LIMIT)
    : nonEmptyTags.value,
);

const hasMoreTags = computed(() =>
  Boolean(props.compact && nonEmptyTags.value.length > COMPACT_TAG_LIMIT),
);
const hasCategories = computed(() =>
  props.categoryTree.some((node) => !props.compact || node.totalPostCount > 0),
);
const runningDays = computed(() =>
  props.stats?.startedAt ? formatRunningDays(props.stats.startedAt, props.locale, now.value) : null,
);
const lastActivity = computed(() =>
  props.stats?.latestActivityAt
    ? formatRelativeActivity(props.stats.latestActivityAt, props.locale, now.value)
    : null,
);
</script>

<template>
  <nav
    :class="
      compact
        ? mobile
          ? 'mt-2.5 flex flex-col gap-[18px] pb-4 sm:grid sm:grid-cols-2 sm:items-start sm:gap-x-8 sm:gap-y-5'
          : 'flex flex-col gap-8'
        : 'mb-5 grid grid-cols-1 items-start gap-[18px] border-y border-hairline pt-3 pb-5 sm:grid-cols-2 sm:gap-x-4 sm:gap-y-3 md:gap-x-8'
    "
    :aria-label="t(locale, 'bookmarkDirectory')"
  >
    <section v-if="compact && stats">
      <h2
        :class="[
          'flex items-center gap-2 font-sans font-ui-medium text-[12px] leading-[1.4] tracking-[0.04em] text-sand-10',
          mobile ? 'mb-1.5' : 'mb-2.5',
        ]"
      >
        {{ t(locale, "siteInfoHeading") }}
      </h2>
      <dl
        :class="[
          'm-0 grid grid-cols-2 tabular-nums',
          mobile ? 'gap-x-3.5 gap-y-2' : 'gap-x-4 gap-y-3',
        ]"
      >
        <div class="flex min-w-0 flex-col gap-0.5">
          <dd class="m-0 font-sans font-ui-medium text-[15px] leading-[1.35] text-ink">
            {{ tf(locale, "siteInfoPostsValue", { count: stats.totalPosts }) }}
          </dd>
          <dt class="font-sans font-ui-regular text-[11.5px] leading-[1.4] text-sand-9">
            {{ t(locale, "siteInfoPostsLabel") }}
          </dt>
        </div>
        <div class="flex min-w-0 flex-col gap-0.5">
          <dd class="m-0 font-sans font-ui-medium text-[15px] leading-[1.35] text-ink">
            {{ tf(locale, "siteInfoCommentsValue", { count: stats.totalComments }) }}
          </dd>
          <dt class="font-sans font-ui-regular text-[11.5px] leading-[1.4] text-sand-9">
            {{ t(locale, "siteInfoCommentsLabel") }}
          </dt>
        </div>
        <div v-if="runningDays" class="flex min-w-0 flex-col gap-0.5">
          <dd class="m-0 font-sans font-ui-medium text-[13.5px] leading-[1.35] text-ink">
            {{ runningDays }}
          </dd>
          <dt class="font-sans font-ui-regular text-[11.5px] leading-[1.4] text-sand-9">
            {{ tf(locale, "siteInfoSince", { date: stats.startedAt }) }}
          </dt>
        </div>
        <div v-if="lastActivity && stats.latestActivityAt" class="flex min-w-0 flex-col gap-0.5">
          <dd class="m-0 font-sans font-ui-medium text-[13.5px] leading-[1.35] text-ink">
            <time :datetime="stats.latestActivityAt" :title="formatIsoDate(stats.latestActivityAt)">
              {{ lastActivity }}
            </time>
          </dd>
          <dt class="font-sans font-ui-regular text-[11.5px] leading-[1.4] text-sand-9">
            {{ t(locale, "siteInfoLastActivity") }}
          </dt>
        </div>
      </dl>
    </section>

    <section v-if="hasCategories">
      <h2
        :class="
          compact
            ? [
                'flex items-center gap-2 font-sans font-ui-medium text-[12px] leading-[1.4] tracking-[0.04em] text-sand-10',
                mobile ? 'mb-1.5' : 'mb-2.5',
              ]
            : 'mb-1 font-sans font-ui-semibold text-[14px] leading-normal text-secondary'
        "
      >
        {{ t(locale, "navCategories") }}
      </h2>
      <CategoryTree :nodes="categoryTree" :hide-empty="compact" :compact="compact" />
    </section>

    <section v-if="visibleTags.length > 0">
      <div class="mb-2 flex items-baseline justify-between gap-3">
        <h2
          :class="
            compact
              ? 'flex items-center gap-2 font-sans font-ui-medium text-[12px] leading-[1.4] tracking-[0.04em] text-sand-10'
              : 'font-sans font-ui-semibold text-[14px] leading-normal text-secondary'
          "
        >
          {{ compact ? t(locale, "popularTagsHeading") : t(locale, "tagsHeading") }}
        </h2>
        <NuxtLink
          v-if="hasMoreTags"
          class="flex-none font-sans font-ui-regular text-[12px] leading-[1.4] text-sand-9 no-underline transition-colors duration-160 ease-ink hover:text-ink"
          to="/categories"
        >
          {{ tf(locale, "allTagsLink", { count: nonEmptyTags.length }) }}
        </NuxtLink>
      </div>
      <div class="flex flex-wrap gap-x-3.5 gap-y-1">
        <NuxtLink
          v-for="tag in visibleTags"
          :key="tag.id"
          class="font-sans font-ui-regular text-[13px] leading-[1.75] text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-160 ease-ink hover:text-ink"
          :to="`/tags/${encodeURIComponent(tag.slug)}`"
        >
          {{ tag.name }}
        </NuxtLink>
      </div>
    </section>

    <div
      v-if="compact"
      :class="mobile && 'sm:col-span-full sm:border-t sm:border-hairline sm:pt-2.5'"
    >
      <NuxtLink
        class="inline-flex min-h-8 items-center font-sans font-ui-regular text-[12.5px] leading-normal tracking-[0.02em] text-sand-10 no-underline transition-colors duration-160 ease-ink hover:text-ink hover:no-underline"
        to="/rss"
      >
        {{ t(locale, "subscribeRss") }}
      </NuxtLink>
    </div>
  </nav>
</template>
