import { type Locale, t } from "#shared/i18n";
import type { ServiceKey, ServicesFormState, SiteFormState } from "../setup-helpers";

export type SetupStep = 1 | 2 | 3 | 4;
export type LaunchPhase = "review" | "launching" | "ready";

export interface SiteFieldErrors {
  name?: string;
  adminName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export type ServiceUpdatePayload = {
  [K in ServiceKey]: {
    key: K;
    patch: Partial<ServicesFormState[K]>;
  };
}[ServiceKey];

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function serviceTitle(locale: Locale, key: ServiceKey): string {
  return key === "database"
    ? t(locale, "setupServiceDb")
    : key === "cache"
      ? t(locale, "setupServiceCache")
      : t(locale, "setupServiceSearch");
}

export function validateSiteForm(
  locale: Locale,
  site: SiteFormState,
): { errors: SiteFieldErrors; firstInvalidId: string | null } {
  const errors: SiteFieldErrors = {};
  let firstInvalidId: string | null = null;
  const mark = (field: keyof SiteFieldErrors, id: string, msg: string) => {
    errors[field] = msg;
    if (!firstInvalidId) firstInvalidId = id;
  };

  if (!site.name.trim()) {
    mark("name", "setup-site-name", t(locale, "setupErrorSiteName"));
  }
  if (!site.adminName.trim()) {
    mark("adminName", "setup-admin-name", t(locale, "setupErrorAdminName"));
  }
  if (!SIMPLE_EMAIL_RE.test(site.email.trim())) {
    mark("email", "setup-admin-email", t(locale, "setupErrorEmail"));
  }
  if (site.password.length < 8 || site.password.length > 128) {
    mark("password", "setup-admin-password", t(locale, "setupErrorPasswordLength"));
  } else if (site.confirmPassword !== site.password) {
    mark("confirmPassword", "setup-admin-confirm", t(locale, "setupErrorPasswordMismatch"));
  }

  return { errors, firstInvalidId };
}
