import type { CustomFontSlotConfig, FontSlot, SiteSettings } from "@penria/schema";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, adminApi } from "@/components/admin/api";
import { prefersReducedMotion } from "@/components/admin/format";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import { SettingsCommentsSection } from "@/components/admin/settings-comments-section";
import { SettingsFontsSection } from "@/components/admin/settings-fonts-section";
import { SettingsProfileSection } from "@/components/admin/settings-profile-section";
import { SettingsSecuritySection } from "@/components/admin/settings-security-section";
import { Button, FeedbackNote, Icon, useSite } from "@/components/ui";
import { type MessageKey, t } from "@/i18n";
import { useInkIndicator } from "@/lib/ink-motion";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

type SectionId = "site-profile" | "typography-fonts" | "comment-policy" | "account-security";

const SETTINGS_SECTIONS: readonly { id: SectionId; labelKey: MessageKey }[] = [
  { id: "site-profile", labelKey: "settingsGroupProfile" },
  { id: "typography-fonts", labelKey: "settingsGroupFonts" },
  { id: "comment-policy", labelKey: "settingsGroupComments" },
  { id: "account-security", labelKey: "settingsGroupSecurity" },
];

const VALID_SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id));

function AdminSettingsPage() {
  const { locale, setSiteFonts } = useSite();
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [locked, setLocked] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "unauthorized">(
    "loading",
  );
  // Preserves mounted sections & dirty drafts when a mid-session write returns 401.
  const [sessionExpired, setSessionExpired] = useState(false);
  const [error, setError] = useState("");
  const [activeSection, setActiveSection] = useState<SectionId>("site-profile");
  const [dirtyMap, setDirtyMap] = useState<Record<SectionId, boolean>>({
    "site-profile": false,
    "typography-fonts": false,
    "comment-policy": false,
    "account-security": false,
  });

  const navRef = useRef<HTMLElement>(null);
  const initialHashAppliedRef = useRef(false);

  useInkIndicator(navRef, settings ? `${activeSection}:${locale}` : null, "underline");

  const loadSettings = useCallback(async () => {
    setLoadState("loading");
    setError("");
    try {
      const res = await adminApi.getSettings();
      setSettings(res.settings);
      setLocked(res.locked);
      setSessionExpired(false);
      setLoadState("ready");
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setLoadState("unauthorized");
        return;
      }
      setError(err instanceof AdminApiError ? err.message : "");
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (settings) {
      setSiteFonts(settings.fonts);
    }
  }, [settings, setSiteFonts]);

  useEffect(() => {
    if (!settings || initialHashAppliedRef.current) return;
    initialHashAppliedRef.current = true;
    const rawHash = window.location.hash.replace(/^#/, "");
    if (VALID_SECTION_IDS.has(rawHash)) {
      const id = rawHash as SectionId;
      setActiveSection(id);
      const target = document.getElementById(id);
      if (target) {
        requestAnimationFrame(() => {
          target.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "start",
          });
        });
      }
    }
  }, [settings]);

  useEffect(() => {
    if (!settings) return;
    const elements = SETTINGS_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    const firstEl = elements[0];
    if (!firstEl) return;

    const nav = navRef.current!;
    const root = document.documentElement;
    const header = document.getElementById("site-header");
    let threshold = 0;
    const updateFromScroll = () => {
      if (window.innerHeight + window.scrollY >= root.scrollHeight - 4) {
        setActiveSection("account-security");
        return;
      }
      let current = firstEl.id as SectionId;
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= threshold) {
          current = el.id as SectionId;
        }
      }
      setActiveSection(current);
    };

    const measure = () => {
      root.style.setProperty("--settings-bar-height", `${nav.offsetHeight}px`);
      const headerHeight = header?.offsetHeight ?? 80;
      threshold = Math.max(headerHeight + 96, window.innerHeight * 0.28);
      updateFromScroll();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    if (header) observer.observe(header);
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", updateFromScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", updateFromScroll);
    };
  }, [settings]);

  // Section-scoped merges so sibling Profile/Comments saves never clobber newer Fonts state.
  const handleProfileUpdated = useCallback((next: SiteSettings) => {
    setSessionExpired(false);
    setSettings((prev) => (prev ? { ...next, fonts: prev.fonts, comments: prev.comments } : next));
  }, []);

  const handleCommentsUpdated = useCallback((next: SiteSettings) => {
    setSessionExpired(false);
    setSettings((prev) => (prev ? { ...prev, comments: next.comments } : next));
  }, []);

  const handleFontSlotUpdated = useCallback((slot: FontSlot, font: CustomFontSlotConfig | null) => {
    setSessionExpired(false);
    setSettings((prev) => (prev ? { ...prev, fonts: { ...prev.fonts, [slot]: font } } : prev));
  }, []);

  const setProfileDirty = useCallback((dirty: boolean) => {
    setDirtyMap((prev) =>
      prev["site-profile"] === dirty ? prev : { ...prev, "site-profile": dirty },
    );
  }, []);

  const setFontsDirty = useCallback((dirty: boolean) => {
    setDirtyMap((prev) =>
      prev["typography-fonts"] === dirty ? prev : { ...prev, "typography-fonts": dirty },
    );
  }, []);

  const setCommentsDirty = useCallback((dirty: boolean) => {
    setDirtyMap((prev) =>
      prev["comment-policy"] === dirty ? prev : { ...prev, "comment-policy": dirty },
    );
  }, []);

  // Keep sections mounted so unsaved dirty drafts survive 401 until the admin signs back in.
  const handleSectionUnauthorized = useCallback(() => {
    setSessionExpired(true);
  }, []);

  const jumpToSection = (id: SectionId) => {
    setActiveSection(id);
    window.history.replaceState(null, "", `#${id}`);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      });
      target.focus({ preventScroll: true });
    }
  };

  return (
    <section aria-labelledby="admin-settings-title">
      <div className="page-head desk-heading">
        <h1 id="admin-settings-title" className="page-title">
          {t(locale, "adminSettingsTitle")}
        </h1>
      </div>

      {loadState === "unauthorized" && !settings ? (
        <SessionExpiredNotice />
      ) : loadState === "loading" && !settings ? (
        <p className="meta">{t(locale, "loading")}</p>
      ) : loadState === "error" && !settings ? (
        <div className="form-stack">
          <FeedbackNote tone="error">{error || t(locale, "loadFailed")}</FeedbackNote>
          <div className="od-cluster">
            <Button onClick={() => void loadSettings()}>
              <Icon icon={RefreshCw} size={14} />
              <span>{t(locale, "retry")}</span>
            </Button>
          </div>
        </div>
      ) : settings ? (
        <>
          {sessionExpired ? (
            <div style={{ marginBlockEnd: 20 }}>
              <SessionExpiredNotice newTab />
            </div>
          ) : null}

          <div className="settings-layout">
            <nav
              ref={navRef}
              className="settings-index"
              data-ink-group="settings"
              aria-label={t(locale, "adminSettingsGroups")}
            >
              {SETTINGS_SECTIONS.map((section) => {
                const isDirty = dirtyMap[section.id];
                return (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="quiet"
                    data-ink-item={section.id}
                    aria-current={activeSection === section.id ? "location" : undefined}
                    onClick={(event) => {
                      event.preventDefault();
                      jumpToSection(section.id);
                    }}
                  >
                    <span>{t(locale, section.labelKey)}</span>
                    {isDirty ? (
                      <>
                        <span
                          className="settings-dirty-dot"
                          aria-hidden="true"
                          title={t(locale, "unsavedChanges")}
                        />
                        <span className="sr-only">{t(locale, "unsavedChanges")}</span>
                      </>
                    ) : null}
                  </a>
                );
              })}
            </nav>

            <div>
              <SettingsProfileSection
                settings={settings}
                locked={locked}
                onUpdated={handleProfileUpdated}
                onDirtyChange={setProfileDirty}
                onUnauthorized={handleSectionUnauthorized}
              />
              <SettingsFontsSection
                fonts={settings.fonts}
                onSlotUpdated={handleFontSlotUpdated}
                onDirtyChange={setFontsDirty}
                onUnauthorized={handleSectionUnauthorized}
              />
              <SettingsCommentsSection
                comments={settings.comments}
                onUpdated={handleCommentsUpdated}
                onDirtyChange={setCommentsDirty}
                onUnauthorized={handleSectionUnauthorized}
              />
              <SettingsSecuritySection onUnauthorized={handleSectionUnauthorized} />
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default function AdminSettingsPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <AdminSettingsPage />
    </AdminAppProvider>
  );
}
