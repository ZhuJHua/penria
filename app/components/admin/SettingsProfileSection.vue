<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "#shared/i18n";
import type { SiteSettings, UpdateSiteSettingsInput } from "#shared/schema";
import { Button, Checkline, FeedbackNote, Field, getFieldDescribedBy } from "~/components/ui";
import { useSiteState } from "~/composables/useSiteState";
import { useToast } from "~/composables/useToast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { isValidSchemeUrl } from "./format";

const HITOKOTO_CATEGORIES = [
  "",
  "i",
  "d",
  "k",
  "h",
  "a",
  "b",
  "c",
  "e",
  "f",
  "g",
  "j",
  "l",
] as const;

const props = defineProps<{
  settings: SiteSettings;
  locked: boolean;
}>();

const emit = defineEmits<{
  updated: [next: SiteSettings];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale } = useSiteState();
const { toast } = useToast();

// Independent saved baseline: sibling section saves never wipe dirty drafts.
const baseline = ref<SiteSettings>(props.settings);

const title = ref(props.settings.title);
const description = ref(props.settings.description);
const author = ref(props.settings.author);
const startedAt = ref(props.settings.startedAt);
const defaultLocale = ref<SiteSettings["defaultLocale"]>(props.settings.defaultLocale);
const defaultTheme = ref<SiteSettings["defaultTheme"]>(props.settings.defaultTheme);
const codeTheme = ref<SiteSettings["codeTheme"]>(props.settings.codeTheme);
const slugStrategy = ref<SiteSettings["slugStrategy"]>(props.settings.slugStrategy);
const captionMode = ref<SiteSettings["captionMode"]>(props.settings.captionMode);
const captionLines = ref(props.settings.captionLines);
const captionCategory = ref<SiteSettings["captionCategory"]>(props.settings.captionCategory);
const captionFallback = ref(props.settings.captionFallback);
const footerHtml = ref(props.settings.footerHtml);
const favicon = ref(props.settings.head.favicon ?? "");
const analyticsScriptUrl = ref(props.settings.head.analytics?.scriptUrl ?? "");
const analyticsWebsiteId = ref(props.settings.head.analytics?.websiteId ?? "");
const analyticsDomains = ref(props.settings.head.analytics?.domains ?? "");
const rssFullText = ref(props.settings.rssFullText);

const saving = ref(false);
const error = ref("");
const faviconError = ref("");
const analyticsUrlError = ref("");

function applyDraftFrom(source: SiteSettings) {
  title.value = source.title;
  description.value = source.description;
  author.value = source.author;
  startedAt.value = source.startedAt;
  defaultLocale.value = source.defaultLocale;
  defaultTheme.value = source.defaultTheme;
  codeTheme.value = source.codeTheme;
  slugStrategy.value = source.slugStrategy;
  captionMode.value = source.captionMode;
  captionLines.value = source.captionLines;
  captionCategory.value = source.captionCategory;
  captionFallback.value = source.captionFallback;
  footerHtml.value = source.footerHtml;
  favicon.value = source.head.favicon ?? "";
  analyticsScriptUrl.value = source.head.analytics?.scriptUrl ?? "";
  analyticsWebsiteId.value = source.head.analytics?.websiteId ?? "";
  analyticsDomains.value = source.head.analytics?.domains ?? "";
  rssFullText.value = source.rssFullText;
  error.value = "";
  faviconError.value = "";
  analyticsUrlError.value = "";
}

const initialFavicon = computed(() => baseline.value.head.favicon ?? "");
const initialAnalyticsUrl = computed(() => baseline.value.head.analytics?.scriptUrl ?? "");
const initialAnalyticsWebsiteId = computed(() => baseline.value.head.analytics?.websiteId ?? "");
const initialAnalyticsDomains = computed(() => baseline.value.head.analytics?.domains ?? "");
const trimmedTitle = computed(() => title.value.trim());
const trimmedFavicon = computed(() => favicon.value.trim());
const trimmedAnalyticsUrl = computed(() => analyticsScriptUrl.value.trim());
const trimmedAnalyticsWebsiteId = computed(() => analyticsWebsiteId.value.trim());
const trimmedAnalyticsDomains = computed(() => analyticsDomains.value.trim());

const analyticsDirty = computed(
  () =>
    trimmedAnalyticsUrl.value !== initialAnalyticsUrl.value ||
    trimmedAnalyticsWebsiteId.value !== initialAnalyticsWebsiteId.value ||
    trimmedAnalyticsDomains.value !== initialAnalyticsDomains.value,
);

const dirty = computed(
  () =>
    (!props.locked &&
      (trimmedTitle.value !== baseline.value.title ||
        description.value !== baseline.value.description ||
        defaultLocale.value !== baseline.value.defaultLocale ||
        trimmedFavicon.value !== initialFavicon.value ||
        analyticsDirty.value)) ||
    author.value !== baseline.value.author ||
    startedAt.value !== baseline.value.startedAt ||
    defaultTheme.value !== baseline.value.defaultTheme ||
    codeTheme.value !== baseline.value.codeTheme ||
    slugStrategy.value !== baseline.value.slugStrategy ||
    captionMode.value !== baseline.value.captionMode ||
    captionLines.value !== baseline.value.captionLines ||
    captionCategory.value !== baseline.value.captionCategory ||
    captionFallback.value !== baseline.value.captionFallback ||
    footerHtml.value !== baseline.value.footerHtml ||
    rssFullText.value !== baseline.value.rssFullText,
);

watch(
  dirty,
  (isDirty) => {
    emit("dirtyChange", isDirty);
  },
  { immediate: true },
);

function isValidFavicon(value: string): boolean {
  if (!value) return true;
  if (/^\/(?!\/)[^\\\s]*$/.test(value)) return true;
  return isValidSchemeUrl(value, ["http:", "https:"]);
}

async function handleSubmit() {
  error.value = "";
  faviconError.value = "";
  analyticsUrlError.value = "";

  if (!props.locked && !trimmedTitle.value) {
    error.value = t(locale.value, "setupErrorSiteName");
    return;
  }
  if (
    !props.locked &&
    trimmedFavicon.value !== initialFavicon.value &&
    !isValidFavicon(trimmedFavicon.value)
  ) {
    faviconError.value = t(locale.value, "letterWebsiteInvalid");
    return;
  }
  if (
    !props.locked &&
    trimmedAnalyticsUrl.value &&
    !isValidSchemeUrl(trimmedAnalyticsUrl.value, ["https:"])
  ) {
    analyticsUrlError.value = t(locale.value, "settingsAnalyticsUrlInvalid");
    return;
  }

  const patch: UpdateSiteSettingsInput = {};
  if (!props.locked) {
    if (trimmedTitle.value !== baseline.value.title) patch.title = trimmedTitle.value;
    if (description.value !== baseline.value.description) patch.description = description.value;
    if (defaultLocale.value !== baseline.value.defaultLocale)
      patch.defaultLocale = defaultLocale.value;
    const headPatch: NonNullable<UpdateSiteSettingsInput["head"]> = {};
    if (trimmedFavicon.value !== initialFavicon.value) {
      headPatch.favicon = trimmedFavicon.value;
    }
    if (analyticsDirty.value) {
      headPatch.analytics = trimmedAnalyticsUrl.value
        ? {
            scriptUrl: trimmedAnalyticsUrl.value,
            websiteId: trimmedAnalyticsWebsiteId.value || null,
            domains: trimmedAnalyticsDomains.value || null,
          }
        : null;
    }
    if (Object.keys(headPatch).length > 0) {
      patch.head = headPatch;
    }
  }
  if (author.value !== baseline.value.author) patch.author = author.value;
  if (startedAt.value !== baseline.value.startedAt) patch.startedAt = startedAt.value;
  if (defaultTheme.value !== baseline.value.defaultTheme) patch.defaultTheme = defaultTheme.value;
  if (codeTheme.value !== baseline.value.codeTheme) patch.codeTheme = codeTheme.value;
  if (slugStrategy.value !== baseline.value.slugStrategy) patch.slugStrategy = slugStrategy.value;
  if (captionMode.value !== baseline.value.captionMode) patch.captionMode = captionMode.value;
  if (captionLines.value !== baseline.value.captionLines) patch.captionLines = captionLines.value;
  if (captionCategory.value !== baseline.value.captionCategory)
    patch.captionCategory = captionCategory.value;
  if (captionFallback.value !== baseline.value.captionFallback)
    patch.captionFallback = captionFallback.value;
  if (footerHtml.value !== baseline.value.footerHtml) patch.footerHtml = footerHtml.value;
  if (rssFullText.value !== baseline.value.rssFullText) patch.rssFullText = rssFullText.value;

  if (Object.keys(patch).length === 0) return;

  saving.value = true;
  try {
    const res = await adminApi.updateSettings(patch);
    baseline.value = res.settings;
    applyDraftFrom(res.settings);
    emit("updated", res.settings);
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    error.value = err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
  } finally {
    saving.value = false;
  }
}

const lockedHint = computed(() =>
  props.locked ? t(locale.value, "settingsFieldLockedHint") : undefined,
);
</script>

<template>
  <section
    id="site-profile"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-180 ease-out scroll-mt-[calc(var(--header-height)+var(--settings-bar-height,0px)+12px)] lg:scroll-mt-[calc(var(--header-height)+16px)] focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-profile-heading"
  >
    <h2
      id="settings-profile-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupProfile") }}
    </h2>

    <form class="grid gap-4 content-start" novalidate @submit.prevent="handleSubmit">
      <FeedbackNote v-if="props.locked" tone="warning">
        {{ t(locale, "settingsLockedByConfig") }}
      </FeedbackNote>
      <FeedbackNote v-if="error" tone="error">{{ error }}</FeedbackNote>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start" :disabled="saving">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field
            :label="t(locale, 'settingsSiteName')"
            html-for="settings-title"
            :hint="lockedHint"
            :required="!props.locked"
            span-all
          >
            <input
              id="settings-title"
              v-model="title"
              type="text"
              maxlength="80"
              :disabled="props.locked"
              :aria-describedby="getFieldDescribedBy('settings-title', { hint: props.locked })"
            >
          </Field>

          <Field
            :label="t(locale, 'settingsTagline')"
            html-for="settings-description"
            :hint="lockedHint"
            span-all
          >
            <input
              id="settings-description"
              v-model="description"
              type="text"
              maxlength="300"
              :disabled="props.locked"
              :aria-describedby="
                getFieldDescribedBy('settings-description', { hint: props.locked })
              "
            >
          </Field>

          <Field :label="t(locale, 'settingsAuthor')" html-for="settings-author">
            <input id="settings-author" v-model="author" type="text" maxlength="100">
          </Field>

          <Field
            :label="t(locale, 'settingsStartedAt')"
            html-for="settings-started-at"
            :hint="t(locale, 'settingsStartedAtHint')"
          >
            <input
              id="settings-started-at"
              v-model="startedAt"
              type="date"
              :aria-describedby="getFieldDescribedBy('settings-started-at', { hint: true })"
            >
          </Field>

          <Field
            :label="t(locale, 'settingsDefaultLocale')"
            html-for="settings-locale"
            :hint="lockedHint"
          >
            <select
              id="settings-locale"
              v-model="defaultLocale"
              :disabled="props.locked"
              :aria-describedby="getFieldDescribedBy('settings-locale', { hint: props.locked })"
            >
              <option value="zh-CN">{{ t(locale, "localeZh") }}</option>
              <option value="en">{{ t(locale, "localeEn") }}</option>
            </select>
          </Field>

          <Field :label="t(locale, 'settingsDefaultTheme')" html-for="settings-theme">
            <select id="settings-theme" v-model="defaultTheme">
              <option value="system">{{ t(locale, "themeSystem") }}</option>
              <option value="light">{{ t(locale, "themeLight") }}</option>
              <option value="dark">{{ t(locale, "themeDark") }}</option>
            </select>
          </Field>

          <Field :label="t(locale, 'settingsCodeTheme')" html-for="settings-code-theme">
            <select id="settings-code-theme" v-model="codeTheme">
              <option value="vitesse">{{ t(locale, "codeThemeVitesse") }}</option>
              <option value="github">{{ t(locale, "codeThemeGithub") }}</option>
              <option value="catppuccin">{{ t(locale, "codeThemeCatppuccin") }}</option>
              <option value="one">{{ t(locale, "codeThemeOne") }}</option>
              <option value="monochrome">{{ t(locale, "codeThemeMonochrome") }}</option>
            </select>
          </Field>

          <Field :label="t(locale, 'settingsSlugStrategy')" html-for="settings-slug-strategy">
            <select id="settings-slug-strategy" v-model="slugStrategy">
              <option value="short-id">{{ t(locale, "settingsSlugShortId") }}</option>
              <option value="sequence">{{ t(locale, "settingsSlugSequence") }}</option>
            </select>
          </Field>

          <Field :label="t(locale, 'settingsEpigraphMode')" html-for="settings-caption-mode">
            <select id="settings-caption-mode" v-model="captionMode">
              <option value="fixed">{{ t(locale, "settingsEpigraphFixed") }}</option>
              <option value="random">{{ t(locale, "settingsEpigraphRandom") }}</option>
              <option value="hitokoto">{{ t(locale, "settingsEpigraphHitokoto") }}</option>
            </select>
          </Field>

          <Field
            v-if="captionMode === 'hitokoto'"
            :label="t(locale, 'hitokotoCategory')"
            html-for="settings-caption-category"
          >
            <select id="settings-caption-category" v-model="captionCategory">
              <option v-for="code in HITOKOTO_CATEGORIES" :key="code" :value="code">
                {{ code ? `${t(locale, `quoteCategory_${code}`)} · ${code}` : t(locale, "all") }}
              </option>
            </select>
          </Field>

          <Field
            v-if="captionMode === 'fixed' || captionMode === 'random'"
            :label="t(locale, 'settingsEpigraphLines')"
            html-for="settings-caption-lines"
            span-all
          >
            <textarea
              id="settings-caption-lines"
              v-model="captionLines"
              rows="4"
              maxlength="6000"
            />
          </Field>

          <Field
            v-if="captionMode === 'hitokoto'"
            :label="t(locale, 'settingsEpigraphFallback')"
            html-for="settings-caption-fallback"
            span-all
          >
            <input
              id="settings-caption-fallback"
              v-model="captionFallback"
              type="text"
              maxlength="200"
            >
          </Field>

          <Field
            :label="t(locale, 'settingsFavicon')"
            html-for="settings-favicon"
            :hint="lockedHint"
            :error="faviconError || undefined"
            span-all
          >
            <input
              id="settings-favicon"
              v-model="favicon"
              type="text"
              :disabled="props.locked"
              placeholder="/favicon.ico"
              :aria-invalid="faviconError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('settings-favicon', {
                  hint: props.locked,
                  error: Boolean(faviconError),
                })
              "
              @input="faviconError && (faviconError = '')"
            >
          </Field>

          <Field
            :label="t(locale, 'settingsAnalyticsUrl')"
            html-for="settings-analytics-url"
            :hint="lockedHint || t(locale, 'settingsAnalyticsUrlHint')"
            :error="analyticsUrlError || undefined"
            span-all
          >
            <input
              id="settings-analytics-url"
              v-model="analyticsScriptUrl"
              type="url"
              :disabled="props.locked"
              placeholder="https://stats.example.com/script.js"
              :aria-invalid="analyticsUrlError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('settings-analytics-url', {
                  hint: true,
                  error: Boolean(analyticsUrlError),
                })
              "
              @input="analyticsUrlError && (analyticsUrlError = '')"
            >
          </Field>

          <Field
            v-if="trimmedAnalyticsUrl"
            :label="t(locale, 'settingsAnalyticsWebsiteId')"
            html-for="settings-analytics-id"
            :hint="lockedHint"
          >
            <input
              id="settings-analytics-id"
              v-model="analyticsWebsiteId"
              type="text"
              maxlength="200"
              :disabled="props.locked"
            >
          </Field>

          <Field
            v-if="trimmedAnalyticsUrl"
            :label="t(locale, 'settingsAnalyticsDomains')"
            html-for="settings-analytics-domains"
            :hint="lockedHint"
          >
            <input
              id="settings-analytics-domains"
              v-model="analyticsDomains"
              type="text"
              maxlength="500"
              :disabled="props.locked"
              placeholder="example.com"
            >
          </Field>

          <Field
            :label="t(locale, 'settingsFooterHtml')"
            html-for="settings-footer-html"
            :hint="t(locale, 'settingsFooterHtmlHint')"
            span-all
          >
            <textarea
              id="settings-footer-html"
              v-model="footerHtml"
              rows="3"
              maxlength="4000"
              placeholder='<a href="https://beian.miit.gov.cn/" target="_blank">粤ICP备XXXXXXXX号</a>'
              :aria-describedby="getFieldDescribedBy('settings-footer-html', { hint: true })"
            />
          </Field>
        </div>

        <Checkline v-model="rssFullText" :label="t(locale, 'settingsRssFull')" />

        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ t(locale, dirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button type="button" :disabled="saving || !dirty" @click="applyDraftFrom(baseline)">
              {{ t(locale, "discardChanges") }}
            </Button>
            <Button type="submit" variant="primary" :disabled="saving || !dirty">
              {{ saving ? t(locale, "saving") : t(locale, "settingsSaveProfile") }}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  </section>
</template>
