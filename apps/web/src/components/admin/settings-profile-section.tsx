import type { SiteSettings, UpdateSiteSettingsInput } from "@penria/schema";
import { type FormEvent, useEffect, useState } from "react";
import {
  Button,
  Checkline,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  useSite,
} from "@/components/ui";
import { t } from "@/i18n";
import { AdminApiError, adminApi } from "./api";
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

interface SettingsProfileSectionProps {
  settings: SiteSettings;
  locked: boolean;
  onUpdated: (next: SiteSettings) => void;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized?: () => void;
}

export function SettingsProfileSection({
  settings,
  locked,
  onUpdated,
  onDirtyChange,
  onUnauthorized,
}: SettingsProfileSectionProps) {
  const { locale, toast } = useSite();

  // Independent saved baseline: sibling section saves (Fonts/Comments) or locale toggles never wipe dirty drafts.
  const [baseline, setBaseline] = useState<SiteSettings>(() => settings);

  const [title, setTitle] = useState(settings.title);
  const [description, setDescription] = useState(settings.description);
  const [author, setAuthor] = useState(settings.author);
  const [startedAt, setStartedAt] = useState(settings.startedAt);
  const [defaultLocale, setDefaultLocale] = useState<SiteSettings["defaultLocale"]>(
    settings.defaultLocale,
  );
  const [defaultTheme, setDefaultTheme] = useState<SiteSettings["defaultTheme"]>(
    settings.defaultTheme,
  );
  const [slugStrategy, setSlugStrategy] = useState<SiteSettings["slugStrategy"]>(
    settings.slugStrategy,
  );
  const [captionMode, setCaptionMode] = useState<SiteSettings["captionMode"]>(settings.captionMode);
  const [captionLines, setCaptionLines] = useState(settings.captionLines);
  const [captionCategory, setCaptionCategory] = useState<SiteSettings["captionCategory"]>(
    settings.captionCategory,
  );
  const [captionFallback, setCaptionFallback] = useState(settings.captionFallback);
  const [about, setAbout] = useState(settings.about);
  const [footerHtml, setFooterHtml] = useState(settings.footerHtml);
  const [favicon, setFavicon] = useState(settings.head.favicon ?? "");
  const [rssFullText, setRssFullText] = useState(settings.rssFullText);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [faviconError, setFaviconError] = useState("");

  function applyDraftFrom(source: SiteSettings) {
    setTitle(source.title);
    setDescription(source.description);
    setAuthor(source.author);
    setStartedAt(source.startedAt);
    setDefaultLocale(source.defaultLocale);
    setDefaultTheme(source.defaultTheme);
    setSlugStrategy(source.slugStrategy);
    setCaptionMode(source.captionMode);
    setCaptionLines(source.captionLines);
    setCaptionCategory(source.captionCategory);
    setCaptionFallback(source.captionFallback);
    setAbout(source.about);
    setFooterHtml(source.footerHtml);
    setFavicon(source.head.favicon ?? "");
    setRssFullText(source.rssFullText);
    setError("");
    setFaviconError("");
  }

  const initialFavicon = baseline.head.favicon ?? "";
  const trimmedTitle = title.trim();
  const trimmedFavicon = favicon.trim();

  const dirty =
    (!locked &&
      (trimmedTitle !== baseline.title ||
        description !== baseline.description ||
        defaultLocale !== baseline.defaultLocale ||
        trimmedFavicon !== initialFavicon)) ||
    author !== baseline.author ||
    startedAt !== baseline.startedAt ||
    defaultTheme !== baseline.defaultTheme ||
    slugStrategy !== baseline.slugStrategy ||
    captionMode !== baseline.captionMode ||
    captionLines !== baseline.captionLines ||
    captionCategory !== baseline.captionCategory ||
    captionFallback !== baseline.captionFallback ||
    about !== baseline.about ||
    footerHtml !== baseline.footerHtml ||
    rssFullText !== baseline.rssFullText;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const isValidFavicon = (value: string): boolean => {
    if (!value) return true;
    if (/^\/(?!\/)[^\\\s]*$/.test(value)) return true;
    return isValidSchemeUrl(value, ["http:", "https:"]);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setFaviconError("");

    if (!locked && !trimmedTitle) {
      setError(t(locale, "setupErrorSiteName"));
      return;
    }
    if (!locked && trimmedFavicon !== initialFavicon && !isValidFavicon(trimmedFavicon)) {
      setFaviconError(t(locale, "letterWebsiteInvalid"));
      return;
    }

    const patch: UpdateSiteSettingsInput = {};
    if (!locked) {
      if (trimmedTitle !== baseline.title) patch.title = trimmedTitle;
      if (description !== baseline.description) patch.description = description;
      if (defaultLocale !== baseline.defaultLocale) patch.defaultLocale = defaultLocale;
      if (trimmedFavicon !== initialFavicon) {
        patch.head = { favicon: trimmedFavicon };
      }
    }
    if (author !== baseline.author) patch.author = author;
    if (startedAt !== baseline.startedAt) patch.startedAt = startedAt;
    if (defaultTheme !== baseline.defaultTheme) patch.defaultTheme = defaultTheme;
    if (slugStrategy !== baseline.slugStrategy) patch.slugStrategy = slugStrategy;
    if (captionMode !== baseline.captionMode) patch.captionMode = captionMode;
    if (captionLines !== baseline.captionLines) patch.captionLines = captionLines;
    if (captionCategory !== baseline.captionCategory) patch.captionCategory = captionCategory;
    if (captionFallback !== baseline.captionFallback) patch.captionFallback = captionFallback;
    if (about !== baseline.about) patch.about = about;
    if (footerHtml !== baseline.footerHtml) patch.footerHtml = footerHtml;
    if (rssFullText !== baseline.rssFullText) patch.rssFullText = rssFullText;

    if (Object.keys(patch).length === 0) return;

    setSaving(true);
    try {
      const res = await adminApi.updateSettings(patch);
      setBaseline(res.settings);
      applyDraftFrom(res.settings);
      onUpdated(res.settings);
      toast(t(locale, "saved"), "success");
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      setError(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"));
    } finally {
      setSaving(false);
    }
  };

  const lockedHint = locked ? t(locale, "settingsFieldLockedHint") : undefined;

  return (
    <section
      className="settings-section"
      id="site-profile"
      tabIndex={-1}
      aria-labelledby="settings-profile-heading"
    >
      <h2 className="section-title" id="settings-profile-heading">
        {t(locale, "settingsGroupProfile")}
      </h2>

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {locked ? (
          <FeedbackNote tone="warning">{t(locale, "settingsLockedByConfig")}</FeedbackNote>
        ) : null}
        {error ? <FeedbackNote tone="error">{error}</FeedbackNote> : null}

        <fieldset className="od-fieldset form-stack" disabled={saving}>
          <div className="form-grid">
            <Field
              label={t(locale, "settingsSiteName")}
              htmlFor="settings-title"
              hint={lockedHint}
              required={!locked}
              spanAll
            >
              <input
                id="settings-title"
                type="text"
                maxLength={80}
                value={title}
                disabled={locked}
                aria-describedby={getFieldDescribedBy("settings-title", { hint: locked })}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>

            <Field
              label={t(locale, "settingsTagline")}
              htmlFor="settings-description"
              hint={lockedHint}
              spanAll
            >
              <input
                id="settings-description"
                type="text"
                maxLength={300}
                value={description}
                disabled={locked}
                aria-describedby={getFieldDescribedBy("settings-description", { hint: locked })}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>

            <Field label={t(locale, "settingsAuthor")} htmlFor="settings-author">
              <input
                id="settings-author"
                type="text"
                maxLength={100}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </Field>

            <Field
              label={t(locale, "settingsStartedAt")}
              htmlFor="settings-started-at"
              hint={t(locale, "settingsStartedAtHint")}
            >
              <input
                id="settings-started-at"
                type="date"
                value={startedAt}
                aria-describedby={getFieldDescribedBy("settings-started-at", { hint: true })}
                onChange={(e) => setStartedAt(e.target.value)}
              />
            </Field>

            <Field
              label={t(locale, "settingsDefaultLocale")}
              htmlFor="settings-locale"
              hint={lockedHint}
            >
              <select
                id="settings-locale"
                value={defaultLocale}
                disabled={locked}
                aria-describedby={getFieldDescribedBy("settings-locale", { hint: locked })}
                onChange={(e) => setDefaultLocale(e.target.value as SiteSettings["defaultLocale"])}
              >
                <option value="zh-CN">{t(locale, "localeZh")}</option>
                <option value="en">{t(locale, "localeEn")}</option>
              </select>
            </Field>

            <Field label={t(locale, "settingsDefaultTheme")} htmlFor="settings-theme">
              <select
                id="settings-theme"
                value={defaultTheme}
                onChange={(e) => setDefaultTheme(e.target.value as SiteSettings["defaultTheme"])}
              >
                <option value="system">{t(locale, "themeSystem")}</option>
                <option value="light">{t(locale, "themeLight")}</option>
                <option value="dark">{t(locale, "themeDark")}</option>
              </select>
            </Field>

            <Field label={t(locale, "settingsSlugStrategy")} htmlFor="settings-slug-strategy">
              <select
                id="settings-slug-strategy"
                value={slugStrategy}
                onChange={(e) => setSlugStrategy(e.target.value as SiteSettings["slugStrategy"])}
              >
                <option value="short-id">{t(locale, "settingsSlugShortId")}</option>
                <option value="sequence">{t(locale, "settingsSlugSequence")}</option>
              </select>
            </Field>

            <Field label={t(locale, "settingsEpigraphMode")} htmlFor="settings-caption-mode">
              <select
                id="settings-caption-mode"
                value={captionMode}
                onChange={(e) => setCaptionMode(e.target.value as SiteSettings["captionMode"])}
              >
                <option value="fixed">{t(locale, "settingsEpigraphFixed")}</option>
                <option value="random">{t(locale, "settingsEpigraphRandom")}</option>
                <option value="hitokoto">{t(locale, "settingsEpigraphHitokoto")}</option>
              </select>
            </Field>

            {captionMode === "hitokoto" ? (
              <Field label={t(locale, "hitokotoCategory")} htmlFor="settings-caption-category">
                <select
                  id="settings-caption-category"
                  value={captionCategory}
                  onChange={(e) =>
                    setCaptionCategory(e.target.value as SiteSettings["captionCategory"])
                  }
                >
                  {HITOKOTO_CATEGORIES.map((code) => (
                    <option key={code} value={code}>
                      {code ? `${t(locale, `quoteCategory_${code}`)} · ${code}` : t(locale, "all")}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}

            {captionMode === "fixed" || captionMode === "random" ? (
              <Field
                label={t(locale, "settingsEpigraphLines")}
                htmlFor="settings-caption-lines"
                spanAll
              >
                <textarea
                  id="settings-caption-lines"
                  rows={4}
                  maxLength={6000}
                  value={captionLines}
                  onChange={(e) => setCaptionLines(e.target.value)}
                />
              </Field>
            ) : null}

            {captionMode === "hitokoto" ? (
              <Field
                label={t(locale, "settingsEpigraphFallback")}
                htmlFor="settings-caption-fallback"
                spanAll
              >
                <input
                  id="settings-caption-fallback"
                  type="text"
                  maxLength={200}
                  value={captionFallback}
                  onChange={(e) => setCaptionFallback(e.target.value)}
                />
              </Field>
            ) : null}

            <Field
              label={t(locale, "settingsFavicon")}
              htmlFor="settings-favicon"
              hint={lockedHint}
              error={faviconError || undefined}
              spanAll
            >
              <input
                id="settings-favicon"
                type="text"
                value={favicon}
                disabled={locked}
                placeholder="/favicon.ico"
                aria-invalid={faviconError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("settings-favicon", {
                  hint: locked,
                  error: Boolean(faviconError),
                })}
                onChange={(e) => {
                  setFavicon(e.target.value);
                  if (faviconError) setFaviconError("");
                }}
              />
            </Field>

            <Field
              label={t(locale, "settingsAbout")}
              htmlFor="settings-about"
              hint={t(locale, "settingsAboutHint")}
              spanAll
            >
              <textarea
                id="settings-about"
                rows={5}
                maxLength={5000}
                value={about}
                aria-describedby={getFieldDescribedBy("settings-about", { hint: true })}
                onChange={(e) => setAbout(e.target.value)}
              />
            </Field>

            <Field
              label={t(locale, "settingsFooterHtml")}
              htmlFor="settings-footer-html"
              hint={t(locale, "settingsFooterHtmlHint")}
              spanAll
            >
              <textarea
                id="settings-footer-html"
                rows={3}
                maxLength={4000}
                value={footerHtml}
                placeholder='<a href="https://beian.miit.gov.cn/" target="_blank">粤ICP备XXXXXXXX号</a>'
                aria-describedby={getFieldDescribedBy("settings-footer-html", { hint: true })}
                onChange={(e) => setFooterHtml(e.target.value)}
              />
            </Field>
          </div>

          <Checkline
            label={t(locale, "settingsRssFull")}
            checked={rssFullText}
            onChange={(e) => setRssFullText(e.target.checked)}
          />

          <div className="settings-section-footer">
            <span className="meta">
              {t(locale, dirty ? "settingsSectionDirty" : "settingsSectionSaved")}
            </span>
            <div className="od-cluster">
              <Button
                type="button"
                disabled={saving || !dirty}
                onClick={() => applyDraftFrom(baseline)}
              >
                {t(locale, "discardChanges")}
              </Button>
              <Button type="submit" variant="primary" disabled={saving || !dirty}>
                {saving ? t(locale, "saving") : t(locale, "settingsSaveProfile")}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
