<script setup lang="ts">
import { FileText } from "@lucide/vue";
import { Dialog, Heading, Icon } from "@penria/ui";
import { type Locale, t } from "#shared/i18n";
import type { PublicNavigation, PublicSidebarSummary, PublicSiteSummary } from "#shared/lib/site";
import type { ThemePreference } from "#shared/lib/theme";
import LinkButton from "~/components/app/LinkButton.vue";
import CategoryTree from "~/components/public/CategoryTree.vue";
import PublicUtilityDock from "~/components/public/PublicUtilityDock.vue";
import { useNavDrawer } from "~/composables/useNavDrawer";
import { usePublicNavigation } from "~/composables/usePublicNavigation";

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

const { primaryItems, hasCategories, tags, currentPage } = usePublicNavigation(props);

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
        <LinkButton
          v-for="item in primaryItems"
          :key="item.href"
          variant="menu"
          :href="item.href"
          :aria-current="item.current"
          class="justify-between"
          @click="requestClose()"
        >
          <span class="inline-flex min-w-0 items-center gap-3">
            <component :is="item.icon" :size="17" class="shrink-0 opacity-75" aria-hidden="true" />
            <span>{{ item.label }}</span>
          </span>
          <span v-if="item.count" class="text-meta text-metadata tabular-nums">
            {{ item.count }}
          </span>
        </LinkButton>
      </nav>

      <section v-if="navigation.pages.length > 0" class="grid gap-1">
        <Heading :level="2" size="label" class="mb-1">
          {{ t(locale, "navPages") }}
        </Heading>
        <div class="-mx-2.5 grid gap-1">
          <LinkButton
            v-for="pg in navigation.pages"
            :key="pg.slug"
            variant="menu"
            :href="`/${pg.slug}`"
            :aria-current="currentPage(`/${pg.slug}`)"
            @click="requestClose()"
          >
            <Icon :icon="FileText" :size="16" class="opacity-65" />
            <span class="truncate">{{ pg.title }}</span>
          </LinkButton>
        </div>
      </section>

      <section v-if="hasCategories" class="border-t border-hairline pt-5">
        <Heading :level="2" size="label" class="mb-2">
          {{ t(locale, "navCategories") }}
        </Heading>
        <CategoryTree :nodes="sidebar.categoryTree" hide-empty @navigate="requestClose()" />
      </section>

      <section v-if="tags.length > 0">
        <Heading :level="2" size="label" class="mb-2">
          {{ t(locale, "popularTagsHeading") }}
        </Heading>
        <div class="flex flex-wrap gap-x-3 gap-y-1.5">
          <NuxtLink
            v-for="tag in tags"
            :key="tag.id"
            :to="tag.href"
            :aria-current="currentPage(tag.href)"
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
