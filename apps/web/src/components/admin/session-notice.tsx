import { buildLoginRedirectHref } from "@/components/admin/api";
import { FeedbackNote, LinkButton, useSite } from "@/components/ui";
import { t } from "@/i18n";

interface SessionExpiredNoticeProps {
  /** Open sign-in in a new tab to preserve unsaved in-memory editor state. */
  newTab?: boolean;
}

export function SessionExpiredNotice({ newTab = false }: SessionExpiredNoticeProps) {
  const { locale } = useSite();
  const href = buildLoginRedirectHref();

  return (
    <div className="surface-inset form-stack" role="alert">
      <FeedbackNote tone="warning">
        <strong>{t(locale, "sessionExpiredTitle")}</strong>
        {" — "}
        {t(locale, "sessionExpiredDesc")}
      </FeedbackNote>
      <div className="od-cluster">
        <LinkButton
          href={href}
          variant="primary"
          target={newTab ? "_blank" : undefined}
          rel={newTab ? "noopener noreferrer" : undefined}
        >
          {t(locale, "signInAgain")}
        </LinkButton>
      </div>
    </div>
  );
}
