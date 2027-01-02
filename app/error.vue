<script setup lang="ts">
import { Button, Heading, UiProvider } from "@penria/ui";
import { storeToRefs } from "pinia";
import type { NuxtError } from "#app";
import { parseLocale, t } from "#shared/i18n";
import { LOCALE_COOKIE } from "#shared/lib/site";
import { parseThemePreference, THEME_COOKIE } from "#shared/lib/theme";
import PublicFrame from "~/components/public/PublicFrame.vue";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSiteStore } from "~/stores/site";
import { uiLabels } from "~/utils/ui-labels";

const props = defineProps<{
  error: NuxtError;
}>();

const siteStore = useSiteStore();
const localeCookie = useCookie(LOCALE_COOKIE).value;
if (localeCookie) {
  siteStore.localeState ??= parseLocale(localeCookie, siteStore.site.defaultLocale);
}
const themeCookie = useCookie(THEME_COOKIE).value;
if (themeCookie) {
  siteStore.themeState ??= parseThemePreference(themeCookie, siteStore.site.defaultTheme);
}
const { site, locale } = storeToRefs(siteStore);
useSiteHead({ mode: "public", noIndex: true, motif: false });

const statusCode = computed(() => props.error.statusCode || 500);
const title = computed(() =>
  statusCode.value === 404
    ? t(locale.value, "notFoundTitle")
    : props.error.statusMessage || t(locale.value, "errorGeneric"),
);

useHead(() => ({
  title: `${title.value} · ${site.value.title}`,
}));

function handleBackHome() {
  void clearError({ redirect: "/" });
}
</script>

<template>
  <UiProvider :locale="locale" :labels="uiLabels(locale)">
    <PublicFrame is-error>
      <div class="mx-auto grid min-w-0 max-w-(--stream) content-start gap-4">
        <p class="type-meta">
          {{ statusCode }}
        </p>
        <Heading :level="1">
          {{ title }}
        </Heading>
        <div>
          <Button as="a" variant="quiet" href="/" @click.prevent="handleBackHome">
            {{ t(locale, "notFoundBack") }}
          </Button>
        </div>
      </div>
    </PublicFrame>
  </UiProvider>
</template>
