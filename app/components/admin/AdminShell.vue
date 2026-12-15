<script setup lang="ts">
import { LogOut } from "lucide-vue-next";
import { computed, ref } from "vue";
import { t } from "#shared/i18n";
import {
  Icon,
  LocaleToggle,
  ThemeToggle,
  useInkIndicator,
  useStickyHeaderMetrics,
} from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";

const links = [
  ["/admin", "navArticles"],
  ["/admin/moments", "navMoments"],
  ["/admin/pages", "navPages"],
  ["/admin/comments", "navLetters"],
  ["/admin/taxonomy", "navTaxonomy"],
  ["/admin/media", "navMedia"],
  ["/admin/settings", "navSettings"],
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
const { site, locale } = useAdminLocale();

const activeNavId = computed(() => {
  const pathname = route.path.replace(/\/$/, "");
  if (pathname.startsWith("/admin/posts/")) return "/admin";
  if (pathname.startsWith("/admin/pages/")) return "/admin/pages";
  return pathname || "/admin";
});

const navRef = ref<HTMLElement | null>(null);
useStickyHeaderMetrics();
useInkIndicator(navRef, () => `${activeNavId.value}:${locale.value}`, "underline");

const year = new Date().getFullYear();
</script>

<template>
  <a class="skip-link" href="#main">
    {{ t(locale, "skipToContent") }}
  </a>

  <header id="site-header" class="site-header shell">
    <div class="header-bar desk">
      <NuxtLink to="/admin" class="brand">
        <span class="wordmark">{{ site.title }}</span>
        <span class="brand-edition">{{ t(locale, "editorialDesk") }}</span>
      </NuxtLink>

      <nav
        ref="navRef"
        class="site-nav"
        data-ink-group="admin-nav"
        :aria-label="t(locale, 'editorialDesk')"
      >
        <NuxtLink
          v-for="[ href, key ] in links"
          :key="href"
          :to="href"
          class="nav-link"
          :aria-current="href === activeNavId ? 'page' : undefined"
        >
          {{ t(locale, key) }}
        </NuxtLink>
      </nav>

      <div class="utilities">
        <ThemeToggle />
        <LocaleToggle />
        <a class="quiet utility-label" href="/">
          {{ t(locale, "viewSite") }}
        </a>

        <button type="button" class="quiet utility-label" @click="emit('signOut')">
          <Icon :icon="LogOut" :size="15" />
          {{ t(locale, "signOut") }}
        </button>
      </div>
    </div>
  </header>

  <main id="main" class="app-main shell" tabindex="-1">
    <slot v-if="props.uncontained" />
    <div v-else class="desk">
      <slot />
    </div>
  </main>

  <footer class="site-footer shell">
    <div class="footer-line desk">
      <p class="meta">
        <span>{{ site.title }}</span> · {{ t(locale, "editorialDesk") }}
        <span aria-hidden="true">/</span> {{ year }}
      </p>
      <a class="quiet" href="/">
        {{ t(locale, "viewSite") }}
      </a>
    </div>
  </footer>
</template>
