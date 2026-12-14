import type { CommentModerationPolicy, CommentSettings, SiteSettings } from "@penria/schema";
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
import { parseBlockedWords } from "./format";

interface SettingsCommentsSectionProps {
  comments: CommentSettings;
  onUpdated: (next: SiteSettings) => void;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized?: () => void;
}

export function SettingsCommentsSection({
  comments,
  onUpdated,
  onDirtyChange,
  onUnauthorized,
}: SettingsCommentsSectionProps) {
  const { locale, toast } = useSite();

  // Independent saved baseline: sibling saves or locale changes never overwrite dirty comment policy drafts.
  const [baseline, setBaseline] = useState<CommentSettings>(() => comments);

  const [moderation, setModeration] = useState<CommentModerationPolicy>(comments.moderation);
  const [maxLinks, setMaxLinks] = useState(String(comments.maxLinks));
  const [blockedText, setBlockedText] = useState(comments.blockedWords.join("\n"));
  const [requireEmail, setRequireEmail] = useState(comments.requireEmail);
  const [gravatarEnabled, setGravatarEnabled] = useState(comments.gravatarEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function applyDraftFrom(source: CommentSettings) {
    setModeration(source.moderation);
    setMaxLinks(String(source.maxLinks));
    setBlockedText(source.blockedWords.join("\n"));
    setRequireEmail(source.requireEmail);
    setGravatarEnabled(source.gravatarEnabled);
    setError("");
  }

  const parsedWords = parseBlockedWords(blockedText);
  const parsedMaxLinks = Math.max(0, Math.min(50, Number.parseInt(maxLinks, 10) || 0));
  const dirty =
    moderation !== baseline.moderation ||
    parsedMaxLinks !== baseline.maxLinks ||
    requireEmail !== baseline.requireEmail ||
    gravatarEnabled !== baseline.gravatarEnabled ||
    parsedWords.join("\n") !== baseline.blockedWords.join("\n");

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const res = await adminApi.updateSettings({
        comments: {
          moderation,
          maxLinks: parsedMaxLinks,
          blockedWords: parsedWords,
          requireEmail,
          gravatarEnabled,
        },
      });
      setBaseline(res.settings.comments);
      applyDraftFrom(res.settings.comments);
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

  return (
    <section
      className="settings-section"
      id="comment-policy"
      tabIndex={-1}
      aria-labelledby="settings-comments-heading"
    >
      <h2 className="section-title" id="settings-comments-heading">
        {t(locale, "settingsGroupComments")}
      </h2>

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? <FeedbackNote tone="error">{error}</FeedbackNote> : null}

        <fieldset className="od-fieldset form-stack" disabled={saving}>
          <div className="form-grid">
            <Field label={t(locale, "commentsPolicyRule")} htmlFor="comments-moderation">
              <select
                id="comments-moderation"
                value={moderation}
                onChange={(e) => setModeration(e.target.value as CommentModerationPolicy)}
              >
                <option value="none">{t(locale, "commentsPolicyNone")}</option>
                <option value="first-time">{t(locale, "commentsPolicyFirstTime")}</option>
                <option value="all">{t(locale, "commentsPolicyAll")}</option>
              </select>
            </Field>

            <Field label={t(locale, "commentsPolicyMaxLinks")} htmlFor="comments-max-links">
              <input
                id="comments-max-links"
                type="number"
                min={0}
                max={50}
                step={1}
                value={maxLinks}
                onChange={(e) => setMaxLinks(e.target.value)}
              />
            </Field>

            <Field
              label={t(locale, "commentsPolicyBlockedWords")}
              htmlFor="comments-blocked-words"
              hint={t(locale, "commentsPolicyBlockedWordsHint")}
              spanAll
            >
              <textarea
                id="comments-blocked-words"
                rows={4}
                value={blockedText}
                aria-describedby={getFieldDescribedBy("comments-blocked-words", { hint: true })}
                onChange={(e) => setBlockedText(e.target.value)}
              />
            </Field>
          </div>

          <Checkline
            label={t(locale, "commentsPolicyRequireEmail")}
            checked={requireEmail}
            onChange={(e) => setRequireEmail(e.target.checked)}
          />

          <Checkline
            label={t(locale, "commentsPolicyGravatar")}
            checked={gravatarEnabled}
            onChange={(e) => setGravatarEnabled(e.target.checked)}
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
                {saving ? t(locale, "saving") : t(locale, "commentsPolicySave")}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
