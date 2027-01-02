import { Archive, BookOpen, Sparkles } from "@lucide/vue";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary } from "#shared/lib/site";

interface PublicNavigationSource {
  locale: Locale;
  navigation: PublicNavigation;
  sidebar: PublicSidebarSummary;
}

/** Links shown by both the sidebar and the phone menu. */
export function usePublicNavigation(source: PublicNavigationSource) {
  const route = useRoute();
  const path = computed(() => route.path.replace(/\/$/, "") || "/");

  const currentPage = (href: string) => (path.value === href ? "page" : undefined);

  const primaryItems = computed(() => {
    const { totalPosts } = source.sidebar.stats;
    const items = [
      {
        href: "/",
        label: t(source.locale, "navArticles"),
        icon: BookOpen,
        count: totalPosts > 0 ? String(totalPosts) : "",
        current: /^\/(posts|categories|tags)\//.test(path.value) ? "true" : currentPage("/"),
      },
      {
        href: "/moments",
        label: t(source.locale, "navMoments"),
        icon: Sparkles,
        count: "",
        current: currentPage("/moments"),
      },
      {
        href: "/archives",
        label: t(source.locale, "navArchive"),
        icon: Archive,
        count: "",
        current: currentPage("/archives"),
      },
    ];
    return source.navigation.moments ? items : items.filter((item) => item.href !== "/moments");
  });

  const hasCategories = computed(() =>
    source.sidebar.categoryTree.some((node) => node.totalPostCount > 0),
  );

  const tags = computed(() =>
    source.sidebar.tags
      .filter((tag) => tag.postCount > 0)
      .sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name, source.locale))
      .map((tag) => ({ ...tag, href: `/tags/${encodeURIComponent(tag.slug)}` })),
  );

  return { primaryItems, hasCategories, tags, currentPage };
}
