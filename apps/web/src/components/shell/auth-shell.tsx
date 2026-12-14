import type { ReactNode } from "react";
import { t } from "@/i18n";
import { useStickyHeaderMetrics } from "@/lib/ink-motion";
import { useSite } from "@/lib/preferences";
import { cn, LocaleToggle, ThemeToggle } from "../ui";

interface AuthShellProps {
  children: ReactNode;
  variant?: "auth" | "setup";
  editionLabel?: string;
  showSiteLink?: boolean;
  hideLocaleToggle?: boolean;
  compactHeader?: boolean;
}

export function AuthShell({
  children,
  variant = "auth",
  editionLabel,
  showSiteLink = variant === "auth",
  hideLocaleToggle = variant === "setup",
  compactHeader = variant === "setup",
}: AuthShellProps) {
  const { site, locale } = useSite();
  useStickyHeaderMetrics();

  const isSetup = variant === "setup";
  const measureClass = isSetup ? "stream setup-sheet" : "stream";
  const bodyClass = isSetup ? "stream setup-sheet" : "stream auth-sheet";
  const label = editionLabel ?? (isSetup ? t(locale, "setupHeading") : t(locale, "editorialDesk"));
  const year = new Date().getFullYear();

  return (
    <>
      <a className="skip-link" href="#main">
        {t(locale, "skipToContent")}
      </a>

      <header
        className={cn("site-header shell", compactHeader && "compact-header")}
        id="site-header"
      >
        <div className={measureClass}>
          <div className="header-line">
            {showSiteLink ? (
              <a className="brand" href="/">
                <span className="wordmark">{site.title}</span>
                <span className="brand-edition">{label}</span>
              </a>
            ) : (
              <span className="brand">
                <span className="wordmark">Penria</span>
                <span className="brand-edition">{label}</span>
              </span>
            )}

            <div className="utilities">
              <ThemeToggle />
              {!hideLocaleToggle ? <LocaleToggle /> : null}
              {showSiteLink ? (
                <a className="quiet utility-label" href="/">
                  {t(locale, "viewSite")}
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <main className="app-main shell" id="main" tabIndex={-1}>
        <div className={bodyClass}>{children}</div>
      </main>

      <footer className="site-footer shell">
        <div className={`footer-line ${measureClass}`}>
          <p className="meta">
            <span>{isSetup ? "Penria" : site.title}</span> · {label}{" "}
            <span aria-hidden="true">/</span> {year}
          </p>
          {showSiteLink ? (
            <a className="quiet" href="/">
              {t(locale, "viewSite")}
            </a>
          ) : null}
        </div>
      </footer>
    </>
  );
}
