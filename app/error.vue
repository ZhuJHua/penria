<script setup lang="ts">
import { setLucideProps } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { NuxtError } from "#app";
import { parseLocale, t } from "#shared/i18n";
import { LOCALE_COOKIE } from "#shared/lib/site";
import { parseThemePreference, THEME_COOKIE } from "#shared/lib/theme";
import PublicFrame from "~/components/public/PublicFrame.vue";
import { ICON_STROKE_WIDTH } from "~/components/ui/field-utils";
import { useSiteHead } from "~/composables/useSiteHead";
import { useSiteStore } from "~/stores/site";

const props = defineProps<{
  error: NuxtError;
}>();

setLucideProps({ strokeWidth: ICON_STROKE_WIDTH });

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
  <PublicFrame is-error>
    <div class="mx-auto grid min-w-0 max-w-(--stream) content-start gap-4">
      <p class="font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums">
        {{ statusCode }}
      </p>
      <h1
        :class="[
          'font-serif font-reading-semibold [overflow-wrap:anywhere] leading-[1.3] md:leading-[1.25]',
          locale === 'en'
            ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
            : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
        ]"
      >
        {{ title }}
      </h1>
      <div>
        <a
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
          href="/"
          @click.prevent="handleBackHome"
        >
          {{ t(locale, "notFoundBack") }}
        </a>
      </div>
    </div>
  </PublicFrame>
</template>
