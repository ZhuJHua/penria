<script setup lang="ts">
import { storeToRefs } from "pinia";
import PublicSidebar from "~/components/public/PublicSidebar.vue";
import { useSiteStore } from "~/stores/site";
import { OPEN_SEARCH_KEY } from "~/utils/public-frame";

withDefaults(
  defineProps<{
    rail?: boolean;
    hasToc?: boolean;
  }>(),
  {
    rail: true,
    hasToc: false,
  },
);

const siteStore = useSiteStore();
const { site, navigation, sidebar, locale, theme } = storeToRefs(siteStore);
const { toggleLocale } = siteStore;
const openSearch = inject(OPEN_SEARCH_KEY, () => {});
</script>

<template>
  <div
    :data-public-columns="rail || undefined"
    :class="
      rail &&
      'mx-auto grid min-w-0 max-w-(--stream) grid-cols-1 items-start gap-8 lg:max-w-(--home-measure) lg:grid-cols-[minmax(0,var(--stream))_var(--bookmark-rail)] lg:justify-between lg:gap-10'
    "
  >
    <div data-public-content class="min-w-0">
      <slot />
    </div>
    <PublicSidebar
      v-if="rail"
      :site="site"
      :navigation="navigation"
      :sidebar="sidebar"
      :locale="locale"
      :theme="theme"
      :has-toc="hasToc"
      @open-search="openSearch"
      @toggle-locale="toggleLocale"
    >
      <template v-if="hasToc" #toc>
        <slot name="toc" />
      </template>
    </PublicSidebar>
  </div>
</template>
