import type {
  SetupCompleteResponse,
  SetupProbeStatus,
  SetupStateResponse,
  SetupTestConnectionResponse,
  SslMode,
} from "@penria/schema";
import { ArrowLeft, ChevronRight, Copy, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  FeedbackNote,
  Field,
  FieldError,
  FieldLine,
  FormGroup,
  getFieldDescribedBy,
  Icon,
  LinkButton,
  SegmentedControl,
  ServiceStamp,
  useSite,
} from "@/components/ui";
import { type Locale, t, tf } from "@/i18n";
import { AdminApiError, adminApi } from "./api";
import { copyToClipboard, isValidSchemeUrl } from "./format";
import {
  buildCompletePayload,
  buildProbeRequest,
  createInitialServicesState,
  createInitialSiteState,
  DEFAULT_MEILISEARCH_INDEX,
  DEFAULT_POSTGRES_PORT,
  type ExistingSiteInfo,
  formatMaskedServiceEndpoint,
  getEffectiveDriverLabel,
  getProbeFeedback,
  getServiceStampInfo,
  hasAnyUserExternalService,
  hasSelectedDbTwoFactor,
  invalidateAllProbes,
  isErrorProbeStatus,
  isPassingProbeStatus,
  isServiceExternal,
  SERVICE_KEYS,
  type ServiceKey,
  type ServicesFormState,
  SSL_MODES,
  serviceNeedsProbe,
  shouldReuseExistingSite,
  validateServiceConfig,
} from "./setup-helpers";

type SetupStep = 1 | 2 | 3 | 4;
type LaunchPhase = "review" | "launching" | "ready";

interface SiteFieldErrors {
  name?: string;
  adminName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SetupWizard({ initialState }: { initialState: SetupStateResponse }) {
  const { locale, setLocale, toast } = useSite();

  const [step, setStep] = useState<SetupStep>(1);
  const [setupClosed, setSetupClosed] = useState(!initialState.setupRequired);
  const [tokenInput, setTokenInput] = useState("");
  const [verifiedToken, setVerifiedToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [services, setServices] = useState<ServicesFormState>(() => createInitialServicesState());
  const servicesRef = useRef(services);
  servicesRef.current = services;

  const [expandedServices, setExpandedServices] = useState<Record<ServiceKey, boolean>>({
    database: false,
    cache: false,
    search: false,
  });
  const [infraBusy, setInfraBusy] = useState(false);
  const [autoProbing, setAutoProbing] = useState(false);
  const [infraError, setInfraError] = useState<string | null>(null);

  const [site, setSite] = useState(() => createInitialSiteState(initialState, locale));
  const [siteErrors, setSiteErrors] = useState<SiteFieldErrors>({});

  const [baseUrlError, setBaseUrlError] = useState<string | null>(null);
  const [authSecret, setAuthSecret] = useState("");
  const [authSecretError, setAuthSecretError] = useState<string | null>(null);
  const [secretDetailsOpen, setSecretDetailsOpen] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchPhase, setLaunchPhase] = useState<LaunchPhase>("review");
  const [readyResult, setReadyResult] = useState<SetupCompleteResponse | null>(null);

  const tokenInputRef = useRef<HTMLInputElement>(null);
  const authSecretInputRef = useRef<HTMLInputElement>(null);
  const focusTokenOnMountRef = useRef(false);
  const autoProbedDbRef = useRef(false);

  const reuse = shouldReuseExistingSite(services);
  const hasTwoFactor = hasSelectedDbTwoFactor(services);
  const requiresManualSecret =
    reuse &&
    hasTwoFactor &&
    !initialState.lockedByEnv.authSecret &&
    !initialState.existingAuthSecretPresent;
  const hasDetectedBaseUrl = Boolean(initialState.detectedBaseUrl.trim());
  const showUseDefaults = hasAnyUserExternalService(initialState, services);

  // Move focus cleanly on step change (and specifically focus token input after 401 bounce).
  useEffect(() => {
    if (step === 1 && focusTokenOnMountRef.current) {
      focusTokenOnMountRef.current = false;
      requestAnimationFrame(() => tokenInputRef.current?.focus());
      return;
    }
    requestAnimationFrame(() => {
      document.getElementById("setup-stage-title")?.focus({ preventScroll: true });
    });
  }, [step]);

  const handleSetupClosedError = useCallback(async () => {
    const fresh = await adminApi.getSetupState().catch(() => null);
    if (!fresh?.setupRequired) {
      setSetupClosed(true);
    }
  }, []);

  const handleUnauthorizedBounce = useCallback(() => {
    setVerifiedToken("");
    setServices((prev) => invalidateAllProbes(prev));
    setLaunchPhase("review");
    setLaunchError(null);
    setInfraError(null);
    setTokenError(t(locale, "setupTokenInvalidError"));
    autoProbedDbRef.current = false;
    focusTokenOnMountRef.current = true;
    setStep(1);
  }, [locale]);

  const formatRateLimit = useCallback(
    (err: AdminApiError) =>
      err.retryAfterSeconds
        ? tf(locale, "setupRateLimitedSeconds", { seconds: err.retryAfterSeconds })
        : t(locale, "authRateLimited"),
    [locale],
  );

  const probeService = useCallback(
    async (
      key: ServiceKey,
      snapshot?: ServicesFormState,
    ): Promise<{
      ok: boolean;
      revision: number;
      status?: SetupProbeStatus;
      existingSite?: ExistingSiteInfo | null;
    }> => {
      const currentServices = snapshot ?? servicesRef.current;
      const check = validateServiceConfig(key, initialState, currentServices);
      if (!check.valid) {
        setExpandedServices((prev) => ({ ...prev, [key]: true }));
        setServices((prev) => ({
          ...prev,
          [key]: {
            ...prev[key],
            probe: "invalid_config",
            latencyMs: null,
            ...(key === "database" ? { existingSite: null } : {}),
          },
        }));
        if (check.focusId) {
          requestAnimationFrame(() => document.getElementById(check.focusId!)?.focus());
        }
        return { ok: false, revision: currentServices[key].revision };
      }

      const token = verifiedToken;
      if (!token) {
        handleUnauthorizedBounce();
        return { ok: false, revision: currentServices[key].revision };
      }

      const nextRev = currentServices[key].revision + 1;
      const testingSnapshot: ServicesFormState = {
        ...servicesRef.current,
        [key]: {
          ...currentServices[key],
          revision: nextRev,
          probe: "testing",
          latencyMs: null,
          ...(key === "database" ? { existingSite: null } : {}),
        },
      };
      servicesRef.current = testingSnapshot;
      setServices(testingSnapshot);

      try {
        const payload = buildProbeRequest(key, token, initialState, currentServices);
        const res: SetupTestConnectionResponse = await adminApi.testSetupConnection(payload);
        if (servicesRef.current[key].revision !== nextRev) {
          return { ok: false, revision: nextRev };
        }
        const resolvedExisting = key === "database" ? (res.existingSite ?? null) : undefined;
        const resolvedSnapshot: ServicesFormState = {
          ...servicesRef.current,
          [key]: {
            ...servicesRef.current[key],
            probe: res.status,
            latencyMs: res.latencyMs,
            ...(key === "database" ? { existingSite: resolvedExisting ?? null } : {}),
          },
        };
        servicesRef.current = resolvedSnapshot;
        setServices(resolvedSnapshot);
        const ok = isPassingProbeStatus(key, res.status);
        if (!ok) {
          setExpandedServices((prev) => ({ ...prev, [key]: true }));
        }
        return {
          ok,
          revision: nextRev,
          status: res.status,
          existingSite: resolvedExisting ?? null,
        };
      } catch (err) {
        if (err instanceof AdminApiError) {
          if (err.status === 401) {
            handleUnauthorizedBounce();
            return { ok: false, revision: nextRev };
          }
          if (err.code === "setup_closed" || err.code === "forbidden_origin") {
            await handleSetupClosedError();
            return { ok: false, revision: nextRev };
          }
          if (err.status === 429) {
            setInfraError(formatRateLimit(err));
          }
        }
        setExpandedServices((prev) => ({ ...prev, [key]: true }));
        if (servicesRef.current[key].revision === nextRev) {
          const failedSnapshot: ServicesFormState = {
            ...servicesRef.current,
            [key]: {
              ...servicesRef.current[key],
              probe: "unreachable",
              latencyMs: null,
              ...(key === "database" ? { existingSite: null } : {}),
            },
          };
          servicesRef.current = failedSnapshot;
          setServices(failedSnapshot);
        }
        return { ok: false, revision: nextRev };
      }
    },
    [
      formatRateLimit,
      handleSetupClosedError,
      handleUnauthorizedBounce,
      initialState,
      verifiedToken,
    ],
  );

  useEffect(() => {
    if (step !== 2 || !verifiedToken || autoProbedDbRef.current) return;
    if (servicesRef.current.database.probe !== "untested") return;
    autoProbedDbRef.current = true;
    setAutoProbing(true);
    void probeService("database").finally(() => setAutoProbing(false));
  }, [probeService, step, verifiedToken]);

  function updateService<K extends ServiceKey>(key: K, patch: Partial<ServicesFormState[K]>) {
    setInfraError(null);
    setServices((prev) => {
      const nextService = {
        ...prev[key],
        ...patch,
        probe: "untested" as const,
        latencyMs: null,
        revision: prev[key].revision + 1,
        ...(key === "database" ? { existingSite: null } : {}),
      };
      const next = { ...prev, [key]: nextService };
      servicesRef.current = next;
      return next;
    });
  }

  function handleLanguageSelect(nextLocale: Locale) {
    setLocale(nextLocale);
    setSite((prev) => ({ ...prev, defaultLocale: nextLocale }));
  }

  async function handleTokenSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tokenBusy || setupClosed) return;
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setTokenError(t(locale, "setupTokenEmptyError"));
      tokenInputRef.current?.focus();
      return;
    }

    setTokenBusy(true);
    setTokenError(null);
    try {
      await adminApi.verifySetupToken(trimmed);
      setVerifiedToken(trimmed);
      setStep(2);
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.code === "setup_closed" || err.code === "forbidden_origin") {
          await handleSetupClosedError();
          setTokenError(err.code === "setup_closed" ? t(locale, "setupClosedError") : err.message);
        } else if (err.status === 429) {
          setTokenError(formatRateLimit(err));
        } else {
          setTokenError(t(locale, "setupTokenInvalidError"));
        }
      } else {
        setTokenError(t(locale, "errorGeneric"));
      }
      requestAnimationFrame(() => tokenInputRef.current?.focus());
    } finally {
      setTokenBusy(false);
    }
  }

  async function runInfraGateAndAdvance(snapshot?: ServicesFormState) {
    if (infraBusy || autoProbing) return;
    setInfraBusy(true);
    setInfraError(null);
    try {
      const targetServices = snapshot ?? servicesRef.current;
      const keysToCheck = SERVICE_KEYS.filter((key) =>
        serviceNeedsProbe(initialState, targetServices, key),
      );
      const expectedRevs: Record<ServiceKey, number> = {
        database: targetServices.database.revision,
        cache: targetServices.cache.revision,
        search: targetServices.search.revision,
      };
      let dbStatus: SetupProbeStatus | "untested" | "testing" = targetServices.database.probe;
      let dbExistingSite: ExistingSiteInfo | null = targetServices.database.existingSite;

      let allOk = true;
      for (const key of keysToCheck) {
        const current = (snapshot ?? servicesRef.current)[key];
        if (isPassingProbeStatus(key, current.probe)) {
          expectedRevs[key] = current.revision;
          if (key === "database") {
            const dbState = (snapshot ?? servicesRef.current).database;
            dbStatus = dbState.probe;
            dbExistingSite = dbState.existingSite;
          }
          continue;
        }
        const res = await probeService(key, snapshot ?? servicesRef.current);
        expectedRevs[key] = res.revision;
        if (key === "database" && res.status) {
          dbStatus = res.status;
          dbExistingSite = res.existingSite ?? null;
        }
        if (!res.ok) allOk = false;
      }

      if (!allOk) {
        setInfraError((prev) => prev ?? t(locale, "setupInfraFixError"));
        return;
      }

      // Guard against any concurrent edit that mutated a service while probes were in flight.
      const unchanged = SERVICE_KEYS.every(
        (key) => servicesRef.current[key].revision === expectedRevs[key],
      );
      if (!unchanged) return;

      const isReuse = dbStatus === "existing_penria_admin" && dbExistingSite !== null;
      setStep(isReuse ? 4 : 3);
    } finally {
      setInfraBusy(false);
    }
  }

  async function handleUseDefaults() {
    if (infraBusy) return;
    const next: ServicesFormState = {
      database: initialState.lockedByEnv.database
        ? servicesRef.current.database
        : {
            ...servicesRef.current.database,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            existingSite: null,
            revision: servicesRef.current.database.revision + 1,
          },
      cache: initialState.lockedByEnv.cache
        ? servicesRef.current.cache
        : {
            ...servicesRef.current.cache,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            revision: servicesRef.current.cache.revision + 1,
          },
      search: initialState.lockedByEnv.search
        ? servicesRef.current.search
        : {
            ...servicesRef.current.search,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            revision: servicesRef.current.search.revision + 1,
          },
    };
    servicesRef.current = next;
    setServices(next);
    setExpandedServices({ database: false, cache: false, search: false });
    await runInfraGateAndAdvance(next);
  }

  function handleSiteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

    setSiteErrors(errors);
    if (firstInvalidId) {
      document.getElementById(firstInvalidId)?.focus();
      return;
    }
    setStep(4);
  }

  async function handleLaunchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (launchPhase === "launching" || setupClosed) return;

    setBaseUrlError(null);
    setAuthSecretError(null);
    setLaunchError(null);

    const trimmedBaseUrl = site.baseUrl.trim();
    if (!initialState.lockedByEnv.baseUrl) {
      if (!isValidSchemeUrl(trimmedBaseUrl, ["http:", "https:"], true)) {
        setBaseUrlError(t(locale, "setupErrorBaseUrl"));
        document.getElementById("setup-review-base")?.focus();
        return;
      }
    }

    const trimmedSecret = authSecret.trim();
    if (!initialState.lockedByEnv.authSecret) {
      if (requiresManualSecret && trimmedSecret.length < 32) {
        setAuthSecretError(
          trimmedSecret.length === 0
            ? t(locale, "setupTwoFactorSecretRequiredError")
            : t(locale, "setupReviewAuthSecretLengthError"),
        );
        setSecretDetailsOpen(true);
        requestAnimationFrame(() => authSecretInputRef.current?.focus());
        return;
      }
      if (trimmedSecret.length > 0 && trimmedSecret.length < 32) {
        setAuthSecretError(t(locale, "setupReviewAuthSecretLengthError"));
        setSecretDetailsOpen(true);
        requestAnimationFrame(() => authSecretInputRef.current?.focus());
        return;
      }
    }

    setLaunchPhase("launching");
    try {
      const payload = buildCompletePayload({
        token: verifiedToken,
        setupState: initialState,
        services: servicesRef.current,
        site,
        authSecret,
      });
      const result = await adminApi.completeSetup(payload);
      // Wipe sensitive fields from memory immediately after completion.
      setTokenInput("");
      setVerifiedToken("");
      setAuthSecret("");
      setSite((prev) => ({ ...prev, password: "", confirmPassword: "" }));
      setServices((prev) => ({
        ...prev,
        database: { ...prev.database, url: "", password: "" },
        cache: { ...prev.cache, url: "" },
        search: { ...prev.search, apiKey: "" },
      }));
      setReadyResult(result);
      setLaunchPhase("ready");
    } catch (err) {
      setLaunchPhase("review");
      if (err instanceof AdminApiError) {
        if (err.status === 401) {
          handleUnauthorizedBounce();
          return;
        }
        if (err.code === "setup_closed" || err.code === "forbidden_origin") {
          await handleSetupClosedError();
          setLaunchError(err.code === "setup_closed" ? t(locale, "setupClosedError") : err.message);
          return;
        }
        if (err.code === "two_factor_secret_required") {
          setAuthSecretError(t(locale, "setupTwoFactorSecretRequiredError"));
          setSecretDetailsOpen(true);
          requestAnimationFrame(() => authSecretInputRef.current?.focus());
          return;
        }
        if (err.status === 429) {
          setLaunchError(formatRateLimit(err));
          return;
        }
        setLaunchError(err.message || t(locale, "setupCompleteFailed"));
      } else {
        setLaunchError(t(locale, "setupCompleteFailed"));
      }
    }
  }

  const progressSteps: { num: SetupStep; code: string; label: string; skipped?: boolean }[] = [
    { num: 1, code: "01", label: t(locale, "setupStepStart") },
    { num: 2, code: "02", label: t(locale, "setupStepConnect") },
    { num: 3, code: "03", label: t(locale, "setupStepCreateSite"), skipped: reuse },
    { num: 4, code: "04", label: t(locale, reuse ? "setupStepReconnect" : "setupStepLaunch") },
  ];

  const tokenCommand = `cat ${initialState.tokenHintPath}`;
  const adminHref = readyResult?.nextAdminPath || "/admin/login";

  return (
    <>
      <ol className="setup-progress" aria-label={t(locale, "setupProgressLabel")}>
        {progressSteps.map((item) => {
          const isCurrent = launchPhase !== "ready" && step === item.num;
          const isCompleted = launchPhase === "ready" || step > item.num;
          return (
            <li
              key={item.num}
              aria-current={isCurrent ? "step" : undefined}
              data-completed={isCompleted && !item.skipped ? "" : undefined}
            >
              <span className="step-index">
                {item.code}
                {item.skipped ? ` · ${t(locale, "setupStepSkipped")}` : ""}
              </span>
              <span className="step-name">{item.label}</span>
            </li>
          );
        })}
      </ol>

      {setupClosed ? (
        <section className="setup-stage" aria-labelledby="setup-stage-title">
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, "setupReadyHeading")}
            </h1>
          </div>
          <div className="surface-inset form-stack">
            <FeedbackNote tone="info">{t(locale, "setupClosedError")}</FeedbackNote>
            <div className="od-cluster">
              <LinkButton href="/admin/login" variant="primary">
                {t(locale, "setupClosedSignInCta")}
              </LinkButton>
            </div>
          </div>
        </section>
      ) : launchPhase === "ready" ? (
        <section className="setup-stage" aria-labelledby="setup-stage-title">
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, "setupReadyHeading")}
            </h1>
            <p className="meta">{t(locale, reuse ? "setupReadyReuseDesc" : "setupReadyNewDesc")}</p>
          </div>
          <div className="od-cluster">
            <LinkButton href={adminHref} variant="primary">
              {t(locale, "setupBtnOpenAdmin")}
            </LinkButton>
            <LinkButton href="/">{t(locale, "setupBtnVisitHome")}</LinkButton>
          </div>
        </section>
      ) : launchPhase === "launching" ? (
        <section className="setup-stage" aria-labelledby="setup-stage-title">
          <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
            {t(locale, reuse ? "setupStepReconnect" : "setupStepLaunch")}
          </h1>
          <div className="setup-pending" role="status" aria-live="polite">
            <div className="setup-pending-head">
              <Icon icon={LoaderCircle} size={18} />
              <span>{t(locale, "setupPendingTitle")}</span>
            </div>
            <p className="meta">{t(locale, "setupPendingDesc")}</p>
          </div>
        </section>
      ) : step === 1 ? (
        <form className="setup-stage" onSubmit={handleTokenSubmit} noValidate>
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, "setupStepStart")}
            </h1>
            <p className="meta">{t(locale, "setupTokenDesc")}</p>
          </div>

          {setupClosed ? (
            <div className="surface-inset form-stack">
              <FeedbackNote tone="info">{t(locale, "setupClosedError")}</FeedbackNote>
              <div className="od-cluster">
                <LinkButton href="/admin/login" variant="primary">
                  {t(locale, "setupClosedSignInCta")}
                </LinkButton>
              </div>
            </div>
          ) : (
            <div className="form-groups">
              <FormGroup
                legend={t(locale, "setupLangHeading")}
                description={t(locale, reuse ? "setupLangHintReuse" : "setupLangHintNew")}
              >
                <div className="setup-lang-picker">
                  <button
                    type="button"
                    className="setup-lang-option"
                    aria-pressed={locale === "zh-CN"}
                    onClick={() => handleLanguageSelect("zh-CN")}
                  >
                    <strong>{t("zh-CN", "localeZh")}</strong>
                    <span className="meta">{t("en", "localeOther")}</span>
                  </button>
                  <button
                    type="button"
                    className="setup-lang-option"
                    aria-pressed={locale === "en"}
                    onClick={() => handleLanguageSelect("en")}
                  >
                    <strong>{t("en", "localeEn")}</strong>
                    <span className="meta">{t("zh-CN", "localeOther")}</span>
                  </button>
                </div>
              </FormGroup>

              <FormGroup legend={t(locale, "setupTokenField")}>
                <FieldLine>
                  <pre className="setup-command input">
                    <code>{tokenCommand}</code>
                  </pre>
                  <Button
                    onClick={() => {
                      void copyToClipboard(tokenCommand).then((ok) =>
                        toast(
                          ok ? t(locale, "copied") : t(locale, "copyFailed"),
                          ok ? "success" : "warning",
                        ),
                      );
                    }}
                  >
                    <Icon icon={Copy} size={14} />
                    {t(locale, "setupTokenCopyCmd")}
                  </Button>
                </FieldLine>

                <Field
                  label={t(locale, "setupTokenField")}
                  htmlFor="setup-token"
                  required
                  hint={verifiedToken ? t(locale, "setupTokenVerifiedHint") : undefined}
                  error={tokenError}
                >
                  <FieldLine>
                    <input
                      ref={tokenInputRef}
                      id="setup-token"
                      type={showToken ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={t(locale, "setupTokenPlaceholder")}
                      disabled={tokenBusy}
                      value={tokenInput}
                      aria-invalid={tokenError ? "true" : undefined}
                      aria-describedby={getFieldDescribedBy("setup-token", {
                        hint: Boolean(verifiedToken),
                        error: Boolean(tokenError),
                      })}
                      onChange={(e) => {
                        setTokenInput(e.currentTarget.value);
                        if (tokenError) setTokenError(null);
                      }}
                    />
                    <Button
                      variant="icon"
                      aria-label={t(locale, showToken ? "setupTokenHide" : "setupTokenShow")}
                      onClick={() => setShowToken((prev) => !prev)}
                    >
                      <Icon icon={showToken ? EyeOff : Eye} size={16} />
                    </Button>
                  </FieldLine>
                </Field>
              </FormGroup>
            </div>
          )}

          {!setupClosed ? (
            <div className="setup-actions">
              <Button type="submit" variant="primary" disabled={tokenBusy}>
                {tokenBusy ? t(locale, "setupBtnVerifying") : t(locale, "setupBtnVerifyContinue")}
              </Button>
            </div>
          ) : null}
        </form>
      ) : step === 2 ? (
        <form
          className="setup-stage"
          onSubmit={(e) => {
            e.preventDefault();
            void runInfraGateAndAdvance();
          }}
          noValidate
        >
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, "setupStepConnect")}
            </h1>
            <p className="meta">{t(locale, "setupInfraDesc")}</p>
          </div>

          <div className="service-stack">
            {SERVICE_KEYS.map((key) => {
              const envManaged = initialState.lockedByEnv[key];
              const external = isServiceExternal(initialState, services, key);
              const stamp = getServiceStampInfo(locale, initialState, services, key);
              const feedback = getProbeFeedback(locale, services, key);
              const isExpanded = expandedServices[key] || isErrorProbeStatus(services[key].probe);
              const serviceName =
                key === "database"
                  ? t(locale, "setupServiceDb")
                  : key === "cache"
                    ? t(locale, "setupServiceCache")
                    : t(locale, "setupServiceSearch");
              const driverLabel = getEffectiveDriverLabel(
                locale,
                initialState,
                services,
                key,
                true,
              );

              return (
                <div className="service" key={key}>
                  <div className="service-summary">
                    <div className="od-field">
                      <strong>{serviceName}</strong>
                      <span className="meta">{driverLabel}</span>
                    </div>
                    <div className="od-cluster">
                      <ServiceStamp tone={stamp.tone}>{stamp.label}</ServiceStamp>
                      {!envManaged ? (
                        <Button
                          variant="quiet"
                          disabled={autoProbing || infraBusy}
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedServices((prev) => ({ ...prev, [key]: !isExpanded }))
                          }
                        >
                          {t(locale, isExpanded ? "setupServiceCollapse" : "setupServiceCustomize")}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {feedback ? (
                    <FeedbackNote tone={feedback.tone}>{feedback.message}</FeedbackNote>
                  ) : null}

                  {envManaged ? (
                    <div className="od-cluster">
                      <span className="meta">{t(locale, "setupEnvManagedNotice")}</span>
                      {serviceNeedsProbe(initialState, services, key) ? (
                        <Button
                          variant="quiet"
                          disabled={services[key].probe === "testing" || infraBusy}
                          onClick={() => void probeService(key)}
                        >
                          {services[key].probe === "testing"
                            ? t(locale, "setupBtnTesting")
                            : t(locale, "setupBtnTestConnection")}
                        </Button>
                      ) : null}
                    </div>
                  ) : isExpanded ? (
                    <fieldset
                      className="od-fieldset service-body"
                      disabled={autoProbing || infraBusy || services[key].probe === "testing"}
                    >
                      <SegmentedControl
                        groupId={`setup-driver-${key}`}
                        ariaLabel={serviceName}
                        value={services[key].driver}
                        onChange={(nextDriver) => {
                          if (key === "database") {
                            updateService("database", { driver: nextDriver });
                          } else if (key === "cache") {
                            updateService("cache", { driver: nextDriver });
                          } else {
                            updateService("search", { driver: nextDriver });
                          }
                        }}
                        options={
                          key === "database"
                            ? [
                                { value: "builtIn", label: t(locale, "setupDriverSqliteDefault") },
                                { value: "external", label: t(locale, "setupDriverPostgres") },
                              ]
                            : key === "cache"
                              ? [
                                  {
                                    value: "builtIn",
                                    label: t(locale, "setupDriverMemoryDefault"),
                                  },
                                  { value: "external", label: t(locale, "setupDriverRedis") },
                                ]
                              : [
                                  {
                                    value: "builtIn",
                                    label: t(locale, "setupDriverMiniSearchDefault"),
                                  },
                                  {
                                    value: "external",
                                    label: t(locale, "setupDriverMeilisearch"),
                                  },
                                ]
                        }
                      />

                      {key === "database" && external ? (
                        <div className="service-form">
                          <SegmentedControl
                            groupId="setup-db-method"
                            ariaLabel={t(locale, "setupDbMethodLabel")}
                            value={services.database.method}
                            onChange={(method) => updateService("database", { method })}
                            options={[
                              { value: "url", label: t(locale, "setupDbMethodUrl") },
                              { value: "fields", label: t(locale, "setupDbMethodFields") },
                            ]}
                          />
                          {services.database.method === "url" ? (
                            <Field
                              label={t(locale, "setupFieldDbUrl")}
                              htmlFor="setup-db-url"
                              required
                            >
                              <input
                                id="setup-db-url"
                                type="url"
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="postgresql://user:pass@host:5432/penria"
                                value={services.database.url}
                                onChange={(e) =>
                                  updateService("database", { url: e.currentTarget.value })
                                }
                              />
                            </Field>
                          ) : (
                            <div className="form-grid">
                              <Field
                                label={t(locale, "setupFieldHost")}
                                htmlFor="setup-db-host"
                                required
                              >
                                <input
                                  id="setup-db-host"
                                  autoComplete="off"
                                  placeholder="127.0.0.1"
                                  value={services.database.host}
                                  onChange={(e) =>
                                    updateService("database", { host: e.currentTarget.value })
                                  }
                                />
                              </Field>
                              <Field label={t(locale, "setupFieldPort")} htmlFor="setup-db-port">
                                <input
                                  id="setup-db-port"
                                  inputMode="numeric"
                                  placeholder={DEFAULT_POSTGRES_PORT}
                                  value={services.database.port}
                                  onChange={(e) =>
                                    updateService("database", { port: e.currentTarget.value })
                                  }
                                />
                              </Field>
                              <Field
                                label={t(locale, "setupFieldDatabase")}
                                htmlFor="setup-db-name"
                                required
                              >
                                <input
                                  id="setup-db-name"
                                  autoComplete="off"
                                  value={services.database.database}
                                  onChange={(e) =>
                                    updateService("database", { database: e.currentTarget.value })
                                  }
                                />
                              </Field>
                              <Field
                                label={t(locale, "setupFieldUser")}
                                htmlFor="setup-db-user"
                                required
                              >
                                <input
                                  id="setup-db-user"
                                  autoComplete="off"
                                  value={services.database.user}
                                  onChange={(e) =>
                                    updateService("database", { user: e.currentTarget.value })
                                  }
                                />
                              </Field>
                              <Field
                                label={t(locale, "setupFieldPassword")}
                                htmlFor="setup-db-password"
                                required
                              >
                                <input
                                  id="setup-db-password"
                                  type="password"
                                  autoComplete="off"
                                  value={services.database.password}
                                  onChange={(e) =>
                                    updateService("database", { password: e.currentTarget.value })
                                  }
                                />
                              </Field>
                              <Field label={t(locale, "setupFieldSslMode")} htmlFor="setup-db-ssl">
                                <select
                                  id="setup-db-ssl"
                                  value={services.database.ssl}
                                  onChange={(e) =>
                                    updateService("database", {
                                      ssl: e.currentTarget.value as SslMode,
                                    })
                                  }
                                >
                                  {SSL_MODES.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                            </div>
                          )}
                        </div>
                      ) : null}

                      {key === "cache" && external ? (
                        <Field
                          label={t(locale, "setupFieldRedisUrl")}
                          htmlFor="setup-cache-url"
                          required
                        >
                          <input
                            id="setup-cache-url"
                            type="url"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="redis://127.0.0.1:6379"
                            value={services.cache.url}
                            onChange={(e) => updateService("cache", { url: e.currentTarget.value })}
                          />
                        </Field>
                      ) : null}

                      {key === "search" && external ? (
                        <div className="form-grid">
                          <Field
                            label={t(locale, "setupFieldMeiliUrl")}
                            htmlFor="setup-search-url"
                            required
                            spanAll
                          >
                            <input
                              id="setup-search-url"
                              type="url"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder="http://127.0.0.1:7700"
                              value={services.search.url}
                              onChange={(e) =>
                                updateService("search", { url: e.currentTarget.value })
                              }
                            />
                          </Field>
                          <Field label={t(locale, "setupFieldMeiliKey")} htmlFor="setup-search-key">
                            <input
                              id="setup-search-key"
                              type="password"
                              autoComplete="off"
                              value={services.search.apiKey}
                              onChange={(e) =>
                                updateService("search", { apiKey: e.currentTarget.value })
                              }
                            />
                          </Field>
                          <Field
                            label={t(locale, "setupFieldMeiliIndex")}
                            htmlFor="setup-search-index"
                          >
                            <input
                              id="setup-search-index"
                              autoComplete="off"
                              placeholder={DEFAULT_MEILISEARCH_INDEX}
                              value={services.search.indexName}
                              onChange={(e) =>
                                updateService("search", { indexName: e.currentTarget.value })
                              }
                            />
                          </Field>
                        </div>
                      ) : null}

                      {serviceNeedsProbe(initialState, services, key) ? (
                        <div className="od-cluster">
                          <Button
                            disabled={autoProbing || services[key].probe === "testing" || infraBusy}
                            onClick={() => void probeService(key)}
                          >
                            {services[key].probe === "testing"
                              ? t(locale, "setupBtnTesting")
                              : t(locale, "setupBtnTestConnection")}
                          </Button>
                        </div>
                      ) : null}
                    </fieldset>
                  ) : null}
                </div>
              );
            })}
          </div>

          <p className="meta">{tf(locale, "setupMediaLocalHint", { path: "/data/uploads" })}</p>
          <FieldError>{infraError}</FieldError>

          <div className="setup-actions">
            <Button disabled={autoProbing || infraBusy} onClick={() => setStep(1)}>
              <Icon icon={ArrowLeft} size={15} />
              {t(locale, "setupBtnBack")}
            </Button>
            <div className="od-cluster">
              {showUseDefaults ? (
                <Button
                  disabled={autoProbing || infraBusy}
                  onClick={() => void handleUseDefaults()}
                >
                  {t(locale, "setupBtnUseDefaults")}
                </Button>
              ) : null}
              <Button type="submit" variant="primary" disabled={autoProbing || infraBusy}>
                {autoProbing || infraBusy
                  ? t(locale, "setupBtnTesting")
                  : t(locale, "setupBtnContinue")}
              </Button>
            </div>
          </div>
        </form>
      ) : step === 3 ? (
        <form className="setup-stage" onSubmit={handleSiteSubmit} noValidate>
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, "setupStepCreateSite")}
            </h1>
            <p className="meta">{t(locale, "setupSiteDesc")}</p>
          </div>

          <div className="form-groups">
            <FormGroup legend={t(locale, "setupSiteGroupInfo")}>
              <Field
                label={t(locale, "setupFieldSiteName")}
                htmlFor="setup-site-name"
                required
                error={siteErrors.name}
              >
                <input
                  id="setup-site-name"
                  maxLength={80}
                  required
                  autoComplete="off"
                  value={site.name}
                  aria-invalid={siteErrors.name ? "true" : undefined}
                  aria-describedby={getFieldDescribedBy("setup-site-name", {
                    error: Boolean(siteErrors.name),
                  })}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setSite((prev) => ({ ...prev, name: value }));
                    if (siteErrors.name) setSiteErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                />
              </Field>

              <Field label={t(locale, "setupFieldTagline")} htmlFor="setup-site-tagline">
                <input
                  id="setup-site-tagline"
                  maxLength={100}
                  autoComplete="off"
                  value={site.tagline}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setSite((prev) => ({ ...prev, tagline: value }));
                  }}
                />
              </Field>
            </FormGroup>

            <FormGroup legend={t(locale, "setupAdminSubheading")}>
              <div className="form-grid">
                <Field
                  label={t(locale, "setupFieldAdminName")}
                  htmlFor="setup-admin-name"
                  required
                  error={siteErrors.adminName}
                >
                  <input
                    id="setup-admin-name"
                    maxLength={48}
                    required
                    autoComplete="nickname"
                    value={site.adminName}
                    aria-invalid={siteErrors.adminName ? "true" : undefined}
                    aria-describedby={getFieldDescribedBy("setup-admin-name", {
                      error: Boolean(siteErrors.adminName),
                    })}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setSite((prev) => ({ ...prev, adminName: value }));
                      if (siteErrors.adminName) {
                        setSiteErrors((prev) => ({ ...prev, adminName: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field
                  label={t(locale, "setupFieldEmail")}
                  htmlFor="setup-admin-email"
                  required
                  error={siteErrors.email}
                >
                  <input
                    id="setup-admin-email"
                    type="email"
                    maxLength={254}
                    required
                    autoComplete="email"
                    value={site.email}
                    aria-invalid={siteErrors.email ? "true" : undefined}
                    aria-describedby={getFieldDescribedBy("setup-admin-email", {
                      error: Boolean(siteErrors.email),
                    })}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setSite((prev) => ({ ...prev, email: value }));
                      if (siteErrors.email) {
                        setSiteErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field
                  label={t(locale, "setupFieldAdminPassword")}
                  htmlFor="setup-admin-password"
                  required
                  hint={t(locale, "setupPasswordHint")}
                  error={siteErrors.password}
                >
                  <input
                    id="setup-admin-password"
                    type="password"
                    maxLength={128}
                    required
                    autoComplete="new-password"
                    value={site.password}
                    aria-invalid={siteErrors.password ? "true" : undefined}
                    aria-describedby={getFieldDescribedBy("setup-admin-password", {
                      hint: true,
                      error: Boolean(siteErrors.password),
                    })}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setSite((prev) => ({ ...prev, password: value }));
                      if (siteErrors.password) {
                        setSiteErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field
                  label={t(locale, "setupFieldConfirmPassword")}
                  htmlFor="setup-admin-confirm"
                  required
                  error={siteErrors.confirmPassword}
                >
                  <input
                    id="setup-admin-confirm"
                    type="password"
                    maxLength={128}
                    required
                    autoComplete="new-password"
                    value={site.confirmPassword}
                    aria-invalid={siteErrors.confirmPassword ? "true" : undefined}
                    aria-describedby={getFieldDescribedBy("setup-admin-confirm", {
                      error: Boolean(siteErrors.confirmPassword),
                    })}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      setSite((prev) => ({ ...prev, confirmPassword: value }));
                      if (siteErrors.confirmPassword) {
                        setSiteErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                      }
                    }}
                  />
                </Field>
              </div>
            </FormGroup>
          </div>

          <div className="setup-actions">
            <Button onClick={() => setStep(2)}>
              <Icon icon={ArrowLeft} size={15} />
              {t(locale, "setupBtnBack")}
            </Button>
            <Button type="submit" variant="primary">
              {t(locale, "setupBtnContinue")}
            </Button>
          </div>
        </form>
      ) : (
        <form className="setup-stage" onSubmit={handleLaunchSubmit} noValidate>
          <div className="step-intro">
            <h1 id="setup-stage-title" className="setup-stage-title" tabIndex={-1}>
              {t(locale, reuse ? "setupStepReconnect" : "setupStepLaunch")}
            </h1>
            {reuse ? <p className="meta">{t(locale, "setupReviewReuseNotice")}</p> : null}
          </div>

          {setupClosed ? (
            <div className="surface-inset form-stack">
              <FeedbackNote tone="info">{t(locale, "setupClosedError")}</FeedbackNote>
              <div className="od-cluster">
                <LinkButton href="/admin/login" variant="primary">
                  {t(locale, "setupClosedSignInCta")}
                </LinkButton>
              </div>
            </div>
          ) : (
            <div className="form-groups">
              <Field
                label={t(locale, "setupFieldBaseUrl")}
                htmlFor="setup-review-base"
                required={!initialState.lockedByEnv.baseUrl}
                hint={
                  initialState.lockedByEnv.baseUrl
                    ? t(locale, "setupEnvManagedNotice")
                    : hasDetectedBaseUrl
                      ? t(locale, "setupBaseUrlDetectedHint")
                      : t(locale, "setupBaseUrlManualHint")
                }
                error={baseUrlError}
              >
                <input
                  id="setup-review-base"
                  type="url"
                  placeholder="https://blog.example.com"
                  autoComplete="off"
                  required={!initialState.lockedByEnv.baseUrl}
                  disabled={initialState.lockedByEnv.baseUrl}
                  value={site.baseUrl}
                  aria-invalid={baseUrlError ? "true" : undefined}
                  aria-describedby={getFieldDescribedBy("setup-review-base", {
                    hint: true,
                    error: Boolean(baseUrlError),
                  })}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setSite((prev) => ({ ...prev, baseUrl: value }));
                    if (baseUrlError) setBaseUrlError(null);
                  }}
                />
              </Field>

              <div className="form-stack">
                {initialState.lockedByEnv.authSecret ? (
                  <p className="meta">
                    <strong>AUTH_SECRET</strong> · {t(locale, "setupSecretSourceEnv")}
                  </p>
                ) : initialState.existingAuthSecretPresent ? (
                  <>
                    <p className="meta">
                      <strong>AUTH_SECRET</strong> · {t(locale, "setupSecretSourceFile")}
                    </p>
                    <details
                      className="setup-secret"
                      open={secretDetailsOpen}
                      onToggle={(e) => setSecretDetailsOpen(e.currentTarget.open)}
                    >
                      <summary className="quiet">
                        <Icon icon={ChevronRight} size={14} />
                        {t(locale, "setupReviewAuthSecretToggle")}
                      </summary>
                      <div className="setup-secret-fields">
                        <Field
                          label="AUTH_SECRET"
                          htmlFor="setup-auth-secret"
                          hint={t(locale, "setupReviewAuthSecretHint")}
                          error={authSecretError}
                        >
                          <input
                            ref={authSecretInputRef}
                            id="setup-auth-secret"
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            value={authSecret}
                            aria-invalid={authSecretError ? "true" : undefined}
                            aria-describedby={getFieldDescribedBy("setup-auth-secret", {
                              hint: true,
                              error: Boolean(authSecretError),
                            })}
                            onChange={(e) => {
                              setAuthSecret(e.currentTarget.value);
                              if (authSecretError) setAuthSecretError(null);
                            }}
                          />
                        </Field>
                      </div>
                    </details>
                  </>
                ) : requiresManualSecret ? (
                  <div className="surface-inset form-stack">
                    <FeedbackNote tone="warning">
                      {t(locale, "setupReviewTwoFactorNotice")}
                    </FeedbackNote>
                    <Field
                      label="AUTH_SECRET"
                      htmlFor="setup-auth-secret"
                      required
                      hint={t(locale, "setupSecretSourceManualRequired")}
                      error={authSecretError}
                    >
                      <input
                        ref={authSecretInputRef}
                        id="setup-auth-secret"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        required
                        value={authSecret}
                        aria-invalid={authSecretError ? "true" : undefined}
                        aria-describedby={getFieldDescribedBy("setup-auth-secret", {
                          hint: true,
                          error: Boolean(authSecretError),
                        })}
                        onChange={(e) => {
                          setAuthSecret(e.currentTarget.value);
                          if (authSecretError) setAuthSecretError(null);
                        }}
                      />
                    </Field>
                  </div>
                ) : (
                  <>
                    <p className="meta">
                      <strong>AUTH_SECRET</strong> · {t(locale, "setupSecretSourceAuto")}
                    </p>
                    <details
                      className="setup-secret"
                      open={secretDetailsOpen}
                      onToggle={(e) => setSecretDetailsOpen(e.currentTarget.open)}
                    >
                      <summary className="quiet">
                        <Icon icon={ChevronRight} size={14} />
                        {t(locale, "setupReviewAuthSecretToggle")}
                      </summary>
                      <div className="setup-secret-fields">
                        <Field
                          label="AUTH_SECRET"
                          htmlFor="setup-auth-secret"
                          hint={t(locale, "setupReviewAuthSecretHint")}
                          error={authSecretError}
                        >
                          <input
                            ref={authSecretInputRef}
                            id="setup-auth-secret"
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            value={authSecret}
                            aria-invalid={authSecretError ? "true" : undefined}
                            aria-describedby={getFieldDescribedBy("setup-auth-secret", {
                              hint: true,
                              error: Boolean(authSecretError),
                            })}
                            onChange={(e) => {
                              setAuthSecret(e.currentTarget.value);
                              if (authSecretError) setAuthSecretError(null);
                            }}
                          />
                        </Field>
                      </div>
                    </details>
                  </>
                )}
              </div>

              <div className="setup-summary surface-inset">
                <dl className="setup-review">
                  <div>
                    <dt className="meta">{t(locale, "setupReviewDeployment")}</dt>
                    <dd>{t(locale, reuse ? "setupReviewModeReuse" : "setupReviewModeNew")}</dd>
                  </div>
                  {reuse && services.database.existingSite ? (
                    <div>
                      <dt className="meta">{t(locale, "setupReviewSite")}</dt>
                      <dd>
                        <strong>{services.database.existingSite.title || "Penria"}</strong>
                        <div className="meta">
                          {tf(locale, "setupReviewExistingStats", {
                            posts: services.database.existingSite.postCount,
                            admins: services.database.existingSite.adminCount,
                          })}
                        </div>
                      </dd>
                    </div>
                  ) : (
                    <>
                      <div>
                        <dt className="meta">{t(locale, "setupReviewSite")}</dt>
                        <dd>
                          <strong>{site.name.trim() || "Penria"}</strong>
                          {site.tagline.trim() ? (
                            <div className="meta">{site.tagline.trim()}</div>
                          ) : null}
                          <div className="meta">
                            {t(locale, site.defaultLocale === "en" ? "localeEn" : "localeZh")}
                          </div>
                        </dd>
                      </div>
                      <div>
                        <dt className="meta">{t(locale, "setupReviewAdmin")}</dt>
                        <dd>
                          {site.adminName.trim()} · {site.email.trim()}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>

                <details>
                  <summary>
                    <Icon icon={ChevronRight} size={14} />
                    <span>{t(locale, "setupServiceSummaryToggle")}</span>
                  </summary>
                  <dl className="setup-review">
                    {SERVICE_KEYS.map((key) => {
                      const label =
                        key === "database"
                          ? t(locale, "setupServiceDb")
                          : key === "cache"
                            ? t(locale, "setupServiceCache")
                            : t(locale, "setupServiceSearch");
                      const driver = getEffectiveDriverLabel(
                        locale,
                        initialState,
                        services,
                        key,
                        true,
                      );
                      const endpoint =
                        !initialState.lockedByEnv[key] && services[key].driver === "external"
                          ? ` · ${formatMaskedServiceEndpoint(key, services)}`
                          : "";
                      return (
                        <div key={key}>
                          <dt className="meta">{label}</dt>
                          <dd>
                            {driver}
                            {endpoint}
                          </dd>
                        </div>
                      );
                    })}
                    <div>
                      <dt className="meta">{t(locale, "setupReviewLocalMedia")}</dt>
                      <dd>/data/uploads</dd>
                    </div>
                  </dl>
                </details>
              </div>
            </div>
          )}

          {launchError ? <FeedbackNote tone="error">{launchError}</FeedbackNote> : null}

          {!setupClosed ? (
            <div className="setup-actions">
              <Button onClick={() => setStep(reuse ? 2 : 3)}>
                <Icon icon={ArrowLeft} size={15} />
                {t(locale, "setupBtnBack")}
              </Button>
              <Button type="submit" variant="primary">
                {t(locale, reuse ? "setupBtnConnectExisting" : "setupBtnLaunch")}
              </Button>
            </div>
          ) : null}
        </form>
      )}
    </>
  );
}
