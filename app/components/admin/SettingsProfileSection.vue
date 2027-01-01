<script setup lang="ts">
import {
  Button,
  type DateControlHandle,
  DatePicker,
  FeedbackNote,
  Field,
  Heading,
  Input,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import { t } from "#shared/i18n/admin";
import type { SiteSettings, UpdateSiteSettingsInput } from "#shared/schema";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { isValidSchemeUrl } from "./format";

const props = defineProps<{
  settings: SiteSettings;
  locked: boolean;
}>();

const emit = defineEmits<{
  updated: [next: SiteSettings];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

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
const caption = ref(props.settings.caption);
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
const startedAtRef = ref<DateControlHandle | null>(null);
const startedAtIncomplete = ref(false);
const startedAtError = ref("");

const localeOptions = computed<SelectOption<SiteSettings["defaultLocale"]>[]>(() => [
  { value: "zh-CN", label: t(locale.value, "localeZh") },
  { value: "en", label: t(locale.value, "localeEn") },
]);

const themeOptions = computed<SelectOption<SiteSettings["defaultTheme"]>[]>(() => [
  { value: "system", label: t(locale.value, "themeSystem") },
  { value: "light", label: t(locale.value, "themeLight") },
  { value: "dark", label: t(locale.value, "themeDark") },
]);

const codeThemeOptions = computed<SelectOption<SiteSettings["codeTheme"]>[]>(() => [
  { value: "vitesse", label: t(locale.value, "codeThemeVitesse") },
  { value: "github", label: t(locale.value, "codeThemeGithub") },
  { value: "catppuccin", label: t(locale.value, "codeThemeCatppuccin") },
  { value: "one", label: t(locale.value, "codeThemeOne") },
  { value: "monochrome", label: t(locale.value, "codeThemeMonochrome") },
]);

const slugStrategyOptions = computed<SelectOption<SiteSettings["slugStrategy"]>[]>(() => [
  { value: "short-id", label: t(locale.value, "settingsSlugShortId") },
  { value: "sequence", label: t(locale.value, "settingsSlugSequence") },
]);

function applyDraftFrom(source: SiteSettings) {
  title.value = source.title;
  description.value = source.description;
  author.value = source.author;
  startedAt.value = source.startedAt;
  startedAtIncomplete.value = false;
  startedAtError.value = "";
  startedAtRef.value?.reset();
  defaultLocale.value = source.defaultLocale;
  defaultTheme.value = source.defaultTheme;
  codeTheme.value = source.codeTheme;
  slugStrategy.value = source.slugStrategy;
  caption.value = source.caption;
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
    startedAtIncomplete.value ||
    defaultTheme.value !== baseline.value.defaultTheme ||
    codeTheme.value !== baseline.value.codeTheme ||
    slugStrategy.value !== baseline.value.slugStrategy ||
    caption.value !== baseline.value.caption ||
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

function handleStartedAtIncomplete(incomplete: boolean) {
  startedAtIncomplete.value = incomplete;
  if (!incomplete) startedAtError.value = "";
}

async function handleSubmit() {
  error.value = "";
  faviconError.value = "";
  analyticsUrlError.value = "";
  startedAtError.value = "";

  if (startedAtIncomplete.value) {
    startedAtError.value = t(locale.value, "settingsDateIncomplete");
    return;
  }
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
  if (caption.value !== baseline.value.caption) patch.caption = caption.value;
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
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-theme ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-profile-heading"
  >
    <Heading :level="2" id="settings-profile-heading" class="mb-3">
      {{ t(locale, "settingsGroupProfile") }}
    </Heading>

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
            <Input
              id="settings-title"
              v-model="title"
              type="text"
              maxlength="80"
              :disabled="props.locked"
            />
          </Field>

          <Field
            :label="t(locale, 'settingsTagline')"
            html-for="settings-description"
            :hint="lockedHint"
            span-all
          >
            <Input
              id="settings-description"
              v-model="description"
              type="text"
              maxlength="300"
              :disabled="props.locked"
            />
          </Field>

          <Field :label="t(locale, 'settingsAuthor')" html-for="settings-author">
            <Input id="settings-author" v-model="author" type="text" maxlength="100" />
          </Field>

          <Field
            :label="t(locale, 'settingsStartedAt')"
            html-for="settings-started-at"
            :hint="t(locale, 'settingsStartedAtHint')"
            :error="startedAtError"
            :disabled="saving"
          >
            <DatePicker
              ref="startedAtRef"
              id="settings-started-at"
              v-model="startedAt"
              @incomplete-change="handleStartedAtIncomplete"
            />
          </Field>

          <Field
            :label="t(locale, 'settingsDefaultLocale')"
            html-for="settings-locale"
            :hint="lockedHint"
          >
            <Select
              id="settings-locale"
              :model-value="defaultLocale"
              :options="localeOptions"
              :disabled="props.locked"
              @update:model-value="(val) => val && (defaultLocale = val)"
            />
          </Field>

          <Field :label="t(locale, 'settingsDefaultTheme')" html-for="settings-theme">
            <Select
              id="settings-theme"
              :model-value="defaultTheme"
              :options="themeOptions"
              @update:model-value="(val) => val && (defaultTheme = val)"
            />
          </Field>

          <Field :label="t(locale, 'settingsCodeTheme')" html-for="settings-code-theme">
            <Select
              id="settings-code-theme"
              :model-value="codeTheme"
              :options="codeThemeOptions"
              @update:model-value="(val) => val && (codeTheme = val)"
            />
          </Field>

          <Field :label="t(locale, 'settingsSlugStrategy')" html-for="settings-slug-strategy">
            <Select
              id="settings-slug-strategy"
              :model-value="slugStrategy"
              :options="slugStrategyOptions"
              @update:model-value="(val) => val && (slugStrategy = val)"
            />
          </Field>

          <Field :label="t(locale, 'settingsCaption')" html-for="settings-caption" span-all>
            <Input id="settings-caption" v-model="caption" type="text" maxlength="300" />
          </Field>

          <Field
            :label="t(locale, 'settingsFavicon')"
            html-for="settings-favicon"
            :hint="lockedHint"
            :error="faviconError || undefined"
            span-all
          >
            <Input
              id="settings-favicon"
              v-model="favicon"
              type="text"
              :disabled="props.locked"
              placeholder="/favicon.ico"
              @input="faviconError && (faviconError = '')"
            />
          </Field>

          <Field
            :label="t(locale, 'settingsAnalyticsUrl')"
            html-for="settings-analytics-url"
            :hint="lockedHint || t(locale, 'settingsAnalyticsUrlHint')"
            :error="analyticsUrlError || undefined"
            span-all
          >
            <Input
              id="settings-analytics-url"
              v-model="analyticsScriptUrl"
              type="url"
              :disabled="props.locked"
              placeholder="https://stats.example.com/script.js"
              @input="analyticsUrlError && (analyticsUrlError = '')"
            />
          </Field>

          <Field
            v-if="trimmedAnalyticsUrl"
            :label="t(locale, 'settingsAnalyticsWebsiteId')"
            html-for="settings-analytics-id"
            :hint="lockedHint"
          >
            <Input
              id="settings-analytics-id"
              v-model="analyticsWebsiteId"
              type="text"
              maxlength="200"
              :disabled="props.locked"
            />
          </Field>

          <Field
            v-if="trimmedAnalyticsUrl"
            :label="t(locale, 'settingsAnalyticsDomains')"
            html-for="settings-analytics-domains"
            :hint="lockedHint"
          >
            <Input
              id="settings-analytics-domains"
              v-model="analyticsDomains"
              type="text"
              maxlength="500"
              :disabled="props.locked"
              placeholder="example.com"
            />
          </Field>

          <Field
            :label="t(locale, 'settingsFooterHtml')"
            html-for="settings-footer-html"
            :hint="t(locale, 'settingsFooterHtmlHint')"
            span-all
          >
            <Textarea
              id="settings-footer-html"
              v-model="footerHtml"
              :rows="3"
              maxlength="4000"
              placeholder='<a href="https://beian.miit.gov.cn/" target="_blank">粤ICP备XXXXXXXX号</a>'
            />
          </Field>
        </div>

        <Switch
          id="settings-rss-full"
          v-model="rssFullText"
          :label="t(locale, 'settingsRssFull')"
        />

        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
        >
          <span class="type-meta">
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
