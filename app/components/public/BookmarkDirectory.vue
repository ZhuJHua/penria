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
    :class="compact ? 'home-bookmarks' : 'tax-directory'"
    :aria-label="t(locale, 'bookmarkDirectory')"
  >
    <section v-if="compact && stats" class="home-section">
      <h2 class="index-title">{{ t(locale, "siteInfoHeading") }}</h2>
      <dl class="home-stats-grid">
        <div class="home-stat-cell">
          <dd class="home-stat-primary">
            {{ tf(locale, "siteInfoPostsValue", { count: stats.totalPosts }) }}
          </dd>
          <dt>{{ t(locale, "siteInfoPostsLabel") }}</dt>
        </div>
        <div class="home-stat-cell">
          <dd class="home-stat-primary">
            {{ tf(locale, "siteInfoCommentsValue", { count: stats.totalComments }) }}
          </dd>
          <dt>{{ t(locale, "siteInfoCommentsLabel") }}</dt>
        </div>
        <div v-if="runningDays" class="home-stat-cell">
          <dd class="home-stat-secondary">{{ runningDays }}</dd>
          <dt>{{ tf(locale, "siteInfoSince", { date: stats.startedAt }) }}</dt>
        </div>
        <div v-if="lastActivity && stats.latestActivityAt" class="home-stat-cell">
          <dd class="home-stat-secondary">
            <time :datetime="stats.latestActivityAt" :title="formatIsoDate(stats.latestActivityAt)">
              {{ lastActivity }}
            </time>
          </dd>
          <dt>{{ t(locale, "siteInfoLastActivity") }}</dt>
        </div>
      </dl>
    </section>

    <section v-if="hasCategories" class="home-section">
      <h2 class="index-title">{{ t(locale, "navCategories") }}</h2>
      <CategoryTree :nodes="categoryTree" :hide-empty="compact" />
    </section>

    <section v-if="visibleTags.length > 0" class="home-section">
      <div class="home-section-head">
        <h2 class="index-title">
          {{ compact ? t(locale, "popularTagsHeading") : t(locale, "tagsHeading") }}
        </h2>
        <NuxtLink v-if="hasMoreTags" class="home-more-link" to="/categories">
          {{ tf(locale, "allTagsLink", { count: nonEmptyTags.length }) }}
        </NuxtLink>
      </div>
      <div class="home-tags">
        <NuxtLink
          v-for="tag in visibleTags"
          :key="tag.id"
          class="home-tag"
          :to="`/tags/${encodeURIComponent(tag.slug)}`"
        >
          {{ tag.name }}
        </NuxtLink>
      </div>
    </section>

    <div v-if="compact">
      <NuxtLink class="quiet home-rss" to="/rss">
        {{ t(locale, "subscribeRss") }}
      </NuxtLink>
    </div>
  </nav>
</template>
