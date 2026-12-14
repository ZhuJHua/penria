import { LogOut } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { t } from "@/i18n";
import { useInkIndicator, useStickyHeaderMetrics } from "@/lib/ink-motion";
import { useSite } from "@/lib/preferences";
import { Icon, LocaleToggle, ThemeToggle } from "../ui";

const links = [
  ["/admin", "navArticles"],
  ["/admin/moments", "navMoments"],
  ["/admin/pages", "navPages"],
  ["/admin/comments", "navLetters"],
  ["/admin/taxonomy", "navTaxonomy"],
  ["/admin/media", "navMedia"],
  ["/admin/settings", "navSettings"],
] as const;

interface AdminShellProps {
  children: ReactNode;
  onSignOut: () => void;
  uncontained: boolean;
}

export function AdminShell({ children, onSignOut, uncontained }: AdminShellProps) {
  const { site, locale } = useSite();
  const pathname = window.location.pathname.replace(/\/$/, "");
  const activeNavId = pathname.startsWith("/admin/posts/")
    ? "/admin"
    : pathname.startsWith("/admin/pages/")
      ? "/admin/pages"
      : pathname;
  const navRef = useRef<HTMLElement>(null);
  useStickyHeaderMetrics();
  useInkIndicator(navRef, `${activeNavId}:${locale}`, "underline");

  const year = new Date().getFullYear();

  return (
    <>
      <a className="skip-link" href="#main">
        {t(locale, "skipToContent")}
      </a>

      <header className="site-header shell" id="site-header">
        <div className="header-bar desk">
          <a href="/admin" className="brand">
            <span className="wordmark">{site.title}</span>
            <span className="brand-edition">{t(locale, "editorialDesk")}</span>
          </a>

          <nav
            ref={navRef}
            className="site-nav"
            data-ink-group="admin-nav"
            aria-label={t(locale, "editorialDesk")}
          >
            {links.map(([href, key]) => {
              const active = href === activeNavId;
              return (
                <a
                  key={href}
                  href={href}
                  className="nav-link"
                  aria-current={active ? "page" : undefined}
                >
                  {t(locale, key)}
                </a>
              );
            })}
          </nav>

          <div className="utilities">
            <ThemeToggle />
            <LocaleToggle />
            <a className="quiet utility-label" href="/">
              {t(locale, "viewSite")}
            </a>

            <button type="button" className="quiet utility-label" onClick={onSignOut}>
              <Icon icon={LogOut} size={15} />
              {t(locale, "signOut")}
            </button>
          </div>
        </div>
      </header>

      <main className="app-main shell" id="main" tabIndex={-1}>
        {uncontained ? children : <div className="desk">{children}</div>}
      </main>

      <footer className="site-footer shell">
        <div className="footer-line desk">
          <p className="meta">
            <span>{site.title}</span> · {t(locale, "editorialDesk")}{" "}
            <span aria-hidden="true">/</span> {year}
          </p>
          <a className="quiet" href="/">
            {t(locale, "viewSite")}
          </a>
        </div>
      </footer>
    </>
  );
}
