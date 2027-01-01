<script setup lang="ts">
import { Archive, BookOpen, FileText, Sparkles } from "@lucide/vue";
import { Dialog, Heading } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import { useNavDrawer } from "~/composables/useNavDrawer";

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

const { requestClose, onCloseAutoFocus } = useNavDrawer({
  open: () => props.open,
  close: () => emit("close"),
  routePath: () => route.fullPath,
  closeOnDesktop: () => !props.isError,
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
  <Dialog
    id="public-menu-drawer"
    :open="open"
    variant="menu"
    :title="t(locale, 'navMenu')"
    @close="emit('close')"
    @close-auto-focus="onCloseAutoFocus"
  >
    <template #header>
      <NuxtLink
        to="/"
        class="inline-flex min-h-touch min-w-0 items-center font-serif font-reading-semibold text-heading-sm leading-none text-ink no-underline hover:no-underline"
        @click="requestClose()"
      >
        <span class="min-w-0 truncate">{{ site.title }}</span>
      </NuxtLink>
    </template>

    <div class="grid gap-6">
      <nav class="-mx-2.5 grid gap-1" :aria-label="t(locale, 'siteNavigation')">
        <NuxtLink
          v-for="item in primaryItems"
          :key="item.href"
          :to="item.href"
          :aria-current="item.exact ? 'page' : undefined"
          :class="[
            'flex min-h-touch items-center justify-between rounded-card px-2.5 py-2 font-sans text-interface leading-[1.4] no-underline transition-colors duration-fast ease-ink hover:no-underline',
            item.active
              ? 'bg-inset font-ui-semibold text-ink'
              : 'font-ui-regular text-secondary hover:text-ink',
          ]"
          @click="requestClose()"
        >
          <span class="inline-flex min-w-0 items-center gap-3">
            <component :is="item.icon" :size="17" class="shrink-0 opacity-75" aria-hidden="true" />
            <span>{{ item.label }}</span>
          </span>
          <span v-if="item.count" class="text-meta text-metadata tabular-nums">
            {{ item.count }}
          </span>
        </NuxtLink>
      </nav>

      <section v-if="navigation.pages.length > 0" class="grid gap-1">
        <Heading :level="2" size="label" class="mb-1">
          {{ t(locale, "navPages") }}
        </Heading>
        <div class="-mx-2.5 grid gap-1">
          <NuxtLink
            v-for="pg in navigation.pages"
            :key="pg.slug"
            :to="`/${pg.slug}`"
            :aria-current="normalizedPath === `/${pg.slug}` ? 'page' : undefined"
            :class="[
              'flex min-h-touch items-center gap-3 rounded-card px-2.5 py-2 font-sans text-interface leading-[1.4] no-underline transition-colors duration-fast ease-ink hover:no-underline',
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
        <Heading :level="2" size="label" class="mb-2">
          {{ t(locale, "navCategories") }}
        </Heading>
        <CategoryTree :nodes="sidebar.categoryTree" hide-empty @navigate="requestClose()" />
      </section>

      <section v-if="nonEmptyTags.length > 0">
        <Heading :level="2" size="label" class="mb-2">
          {{ t(locale, "popularTagsHeading") }}
        </Heading>
        <div class="flex flex-wrap gap-x-3 gap-y-1.5">
          <NuxtLink
            v-for="tag in nonEmptyTags"
            :key="tag.id"
            :to="`/tags/${encodeURIComponent(tag.slug)}`"
            :aria-current="
              normalizedPath === `/tags/${encodeURIComponent(tag.slug)}` ? 'page' : undefined
            "
            class="-mx-1.5 px-1.5 py-1.5 font-sans font-ui-regular text-control leading-[1.75] text-secondary no-underline [overflow-wrap:anywhere] transition-colors duration-fast ease-ink hover:text-ink aria-[current=page]:font-ui-semibold aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:underline-offset-4"
            @click="requestClose()"
          >
            #{{ tag.name }}
          </NuxtLink>
        </div>
      </section>
    </div>

    <template #footer>
      <PublicUtilityDock
        :locale="locale"
        :theme="theme"
        size="touch"
        @open-search="handleOpenSearch"
        @toggle-locale="emit('toggleLocale')"
        @navigate="requestClose()"
      />
    </template>
  </Dialog>
</template>
