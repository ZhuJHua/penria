<script setup lang="ts">
import { ArrowLeft, ChevronRight, Copy, Eye, EyeOff, LoaderCircle } from "lucide-vue-next";
import { computed, nextTick, ref, watch } from "vue";
import { type Locale, t, tf } from "#shared/i18n";
import type {
  OpenSetupState,
  SetupCompleteResponse,
  SetupProbeStatus,
  SetupTestConnectionResponse,
  SslMode,
} from "#shared/schema";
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
} from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, adminApi } from "~/utils/admin-api";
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

const props = defineProps<{
  initialState: OpenSetupState;
}>();

const { locale, setLocale, toast } = useAdminLocale();

const step = ref<SetupStep>(1);
const setupClosed = ref(false);
const tokenInput = ref("");
const verifiedToken = ref("");
const showToken = ref(false);
const tokenBusy = ref(false);
const tokenError = ref<string | null>(null);

const services = ref<ServicesFormState>(createInitialServicesState());
const expandedServices = ref<Record<ServiceKey, boolean>>({
  database: false,
  cache: false,
  search: false,
});
const infraBusy = ref(false);
const autoProbing = ref(false);
const infraError = ref<string | null>(null);

const site = ref(createInitialSiteState(props.initialState, locale.value));
const siteErrors = ref<SiteFieldErrors>({});

const baseUrlError = ref<string | null>(null);
const authSecret = ref("");
const authSecretError = ref<string | null>(null);
const secretDetailsOpen = ref(false);
const launchError = ref<string | null>(null);
const launchPhase = ref<LaunchPhase>("review");
const readyResult = ref<SetupCompleteResponse | null>(null);

const tokenInputRef = ref<HTMLInputElement | null>(null);
const authSecretInputRef = ref<HTMLInputElement | null>(null);
let focusTokenOnMount = false;
let autoProbedDb = false;

const reuse = computed(() => shouldReuseExistingSite(services.value));
const hasTwoFactor = computed(() => hasSelectedDbTwoFactor(services.value));
const requiresManualSecret = computed(
  () =>
    reuse.value &&
    hasTwoFactor.value &&
    !props.initialState.lockedByEnv.authSecret &&
    !props.initialState.existingAuthSecretPresent,
);
const hasDetectedBaseUrl = computed(() => Boolean(props.initialState.detectedBaseUrl.trim()));
const showUseDefaults = computed(() =>
  hasAnyUserExternalService(props.initialState, services.value),
);

watch(step, async (nextStep) => {
  await nextTick();
  if (nextStep === 1 && focusTokenOnMount) {
    focusTokenOnMount = false;
    tokenInputRef.value?.focus();
    return;
  }
  document.getElementById("setup-stage-title")?.focus({ preventScroll: true });
});

async function handleSetupClosedError() {
  const fresh = await adminApi.getSetupState().catch(() => null);
  if (!fresh?.setupRequired) {
    setupClosed.value = true;
  }
}

function handleUnauthorizedBounce() {
  verifiedToken.value = "";
  services.value = invalidateAllProbes(services.value);
  launchPhase.value = "review";
  launchError.value = null;
  infraError.value = null;
  tokenError.value = t(locale.value, "setupTokenInvalidError");
  autoProbedDb = false;
  focusTokenOnMount = true;
  step.value = 1;
}

function formatRateLimit(err: AdminApiError) {
  return err.retryAfterSeconds
    ? tf(locale.value, "setupRateLimitedSeconds", { seconds: err.retryAfterSeconds })
    : t(locale.value, "authRateLimited");
}

async function probeService(
  key: ServiceKey,
  snapshot?: ServicesFormState,
): Promise<{
  ok: boolean;
  revision: number;
  status?: SetupProbeStatus;
  existingSite?: ExistingSiteInfo | null;
}> {
  const currentServices = snapshot ?? services.value;
  const check = validateServiceConfig(key, props.initialState, currentServices);
  if (!check.valid) {
    expandedServices.value = { ...expandedServices.value, [key]: true };
    services.value = {
      ...services.value,
      [key]: {
        ...services.value[key],
        probe: "invalid_config",
        latencyMs: null,
        ...(key === "database" ? { existingSite: null } : {}),
      },
    };
    if (check.focusId) {
      await nextTick();
      document.getElementById(check.focusId)?.focus();
    }
    return { ok: false, revision: currentServices[key].revision };
  }

  const token = verifiedToken.value;
  if (!token) {
    handleUnauthorizedBounce();
    return { ok: false, revision: currentServices[key].revision };
  }

  const nextRev = currentServices[key].revision + 1;
  services.value = {
    ...services.value,
    [key]: {
      ...currentServices[key],
      revision: nextRev,
      probe: "testing",
      latencyMs: null,
      ...(key === "database" ? { existingSite: null } : {}),
    },
  };

  try {
    const payload = buildProbeRequest(key, token, props.initialState, currentServices);
    const res: SetupTestConnectionResponse = await adminApi.testSetupConnection(payload);
    if (services.value[key].revision !== nextRev) {
      return { ok: false, revision: nextRev };
    }
    const resolvedExisting = key === "database" ? (res.existingSite ?? null) : undefined;
    services.value = {
      ...services.value,
      [key]: {
        ...services.value[key],
        probe: res.status,
        latencyMs: res.latencyMs,
        ...(key === "database" ? { existingSite: resolvedExisting ?? null } : {}),
      },
    };
    const ok = isPassingProbeStatus(key, res.status);
    if (!ok) {
      expandedServices.value = { ...expandedServices.value, [key]: true };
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
        infraError.value = formatRateLimit(err);
      }
    }
    expandedServices.value = { ...expandedServices.value, [key]: true };
    if (services.value[key].revision === nextRev) {
      services.value = {
        ...services.value,
        [key]: {
          ...services.value[key],
          probe: "unreachable",
          latencyMs: null,
          ...(key === "database" ? { existingSite: null } : {}),
        },
      };
    }
    return { ok: false, revision: nextRev };
  }
}

watch([step, verifiedToken], ([currentStep, token]) => {
  if (currentStep !== 2 || !token || autoProbedDb) return;
  if (services.value.database.probe !== "untested") return;
  autoProbedDb = true;
  autoProbing.value = true;
  void probeService("database").finally(() => {
    autoProbing.value = false;
  });
});

function updateService<K extends ServiceKey>(key: K, patch: Partial<ServicesFormState[K]>) {
  infraError.value = null;
  const prev = services.value;
  services.value = {
    ...prev,
    [key]: {
      ...prev[key],
      ...patch,
      probe: "untested" as const,
      latencyMs: null,
      revision: prev[key].revision + 1,
      ...(key === "database" ? { existingSite: null } : {}),
    },
  };
}

function handleLanguageSelect(nextLocale: Locale) {
  setLocale(nextLocale);
  site.value = { ...site.value, defaultLocale: nextLocale };
}

async function copyTokenCommand() {
  const ok = await copyToClipboard(tokenCommand.value);
  toast(ok ? t(locale.value, "copied") : t(locale.value, "copyFailed"), ok ? "success" : "warning");
}

async function handleTokenSubmit() {
  if (tokenBusy.value || setupClosed.value) return;
  const trimmed = tokenInput.value.trim();
  if (!trimmed) {
    tokenError.value = t(locale.value, "setupTokenEmptyError");
    tokenInputRef.value?.focus();
    return;
  }

  tokenBusy.value = true;
  tokenError.value = null;
  try {
    await adminApi.verifySetupToken(trimmed);
    verifiedToken.value = trimmed;
    step.value = 2;
  } catch (err) {
    if (err instanceof AdminApiError) {
      if (err.code === "setup_closed" || err.code === "forbidden_origin") {
        await handleSetupClosedError();
        tokenError.value =
          err.code === "setup_closed" ? t(locale.value, "setupClosedError") : err.message;
      } else if (err.status === 429) {
        tokenError.value = formatRateLimit(err);
      } else {
        tokenError.value = t(locale.value, "setupTokenInvalidError");
      }
    } else {
      tokenError.value = t(locale.value, "errorGeneric");
    }
    await nextTick();
    tokenInputRef.value?.focus();
  } finally {
    tokenBusy.value = false;
  }
}

async function runInfraGateAndAdvance(snapshot?: ServicesFormState) {
  if (infraBusy.value || autoProbing.value) return;
  infraBusy.value = true;
  infraError.value = null;
  try {
    const targetServices = snapshot ?? services.value;
    const keysToCheck = SERVICE_KEYS.filter((key) =>
      serviceNeedsProbe(props.initialState, targetServices, key),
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
      const current = (snapshot ?? services.value)[key];
      if (isPassingProbeStatus(key, current.probe)) {
        expectedRevs[key] = current.revision;
        if (key === "database") {
          const dbState = (snapshot ?? services.value).database;
          dbStatus = dbState.probe;
          dbExistingSite = dbState.existingSite;
        }
        continue;
      }
      const res = await probeService(key, snapshot ?? services.value);
      expectedRevs[key] = res.revision;
      if (key === "database" && res.status) {
        dbStatus = res.status;
        dbExistingSite = res.existingSite ?? null;
      }
      if (!res.ok) allOk = false;
    }

    if (!allOk) {
      infraError.value = infraError.value ?? t(locale.value, "setupInfraFixError");
      return;
    }

    const unchanged = SERVICE_KEYS.every(
      (key) => services.value[key].revision === expectedRevs[key],
    );
    if (!unchanged) return;

    const isReuse = dbStatus === "existing_penria_admin" && dbExistingSite !== null;
    step.value = isReuse ? 4 : 3;
  } finally {
    infraBusy.value = false;
  }
}

async function handleUseDefaults() {
  if (infraBusy.value) return;
  const prev = services.value;
  const next: ServicesFormState = {
    database: props.initialState.lockedByEnv.database
      ? prev.database
      : {
          ...prev.database,
          driver: "builtIn",
          probe: "untested",
          latencyMs: null,
          existingSite: null,
          revision: prev.database.revision + 1,
        },
    cache: props.initialState.lockedByEnv.cache
      ? prev.cache
      : {
          ...prev.cache,
          driver: "builtIn",
          probe: "untested",
          latencyMs: null,
          revision: prev.cache.revision + 1,
        },
    search: props.initialState.lockedByEnv.search
      ? prev.search
      : {
          ...prev.search,
          driver: "builtIn",
          probe: "untested",
          latencyMs: null,
          revision: prev.search.revision + 1,
        },
  };
  services.value = next;
  expandedServices.value = { database: false, cache: false, search: false };
  await runInfraGateAndAdvance(next);
}

function handleSiteSubmit() {
  const errors: SiteFieldErrors = {};
  let firstInvalidId: string | null = null;
  const mark = (field: keyof SiteFieldErrors, id: string, msg: string) => {
    errors[field] = msg;
    if (!firstInvalidId) firstInvalidId = id;
  };

  if (!site.value.name.trim()) {
    mark("name", "setup-site-name", t(locale.value, "setupErrorSiteName"));
  }
  if (!site.value.adminName.trim()) {
    mark("adminName", "setup-admin-name", t(locale.value, "setupErrorAdminName"));
  }
  if (!SIMPLE_EMAIL_RE.test(site.value.email.trim())) {
    mark("email", "setup-admin-email", t(locale.value, "setupErrorEmail"));
  }
  if (site.value.password.length < 8 || site.value.password.length > 128) {
    mark("password", "setup-admin-password", t(locale.value, "setupErrorPasswordLength"));
  } else if (site.value.confirmPassword !== site.value.password) {
    mark("confirmPassword", "setup-admin-confirm", t(locale.value, "setupErrorPasswordMismatch"));
  }

  siteErrors.value = errors;
  if (firstInvalidId) {
    document.getElementById(firstInvalidId)?.focus();
    return;
  }
  step.value = 4;
}

async function handleLaunchSubmit() {
  if (launchPhase.value === "launching" || setupClosed.value) return;

  baseUrlError.value = null;
  authSecretError.value = null;
  launchError.value = null;

  const trimmedBaseUrl = site.value.baseUrl.trim();
  if (!props.initialState.lockedByEnv.baseUrl) {
    if (!isValidSchemeUrl(trimmedBaseUrl, ["http:", "https:"], true)) {
      baseUrlError.value = t(locale.value, "setupErrorBaseUrl");
      document.getElementById("setup-review-base")?.focus();
      return;
    }
  }

  const trimmedSecret = authSecret.value.trim();
  if (!props.initialState.lockedByEnv.authSecret) {
    if (requiresManualSecret.value && trimmedSecret.length < 32) {
      authSecretError.value =
        trimmedSecret.length === 0
          ? t(locale.value, "setupTwoFactorSecretRequiredError")
          : t(locale.value, "setupReviewAuthSecretLengthError");
      secretDetailsOpen.value = true;
      await nextTick();
      authSecretInputRef.value?.focus();
      return;
    }
    if (trimmedSecret.length > 0 && trimmedSecret.length < 32) {
      authSecretError.value = t(locale.value, "setupReviewAuthSecretLengthError");
      secretDetailsOpen.value = true;
      await nextTick();
      authSecretInputRef.value?.focus();
      return;
    }
  }

  launchPhase.value = "launching";
  try {
    const payload = buildCompletePayload({
      token: verifiedToken.value,
      setupState: props.initialState,
      services: services.value,
      site: site.value,
      authSecret: authSecret.value,
    });
    const result = await adminApi.completeSetup(payload);
    // Wipe sensitive fields from memory immediately after completion.
    tokenInput.value = "";
    verifiedToken.value = "";
    authSecret.value = "";
    site.value = { ...site.value, password: "", confirmPassword: "" };
    services.value = {
      ...services.value,
      database: { ...services.value.database, url: "", password: "" },
      cache: { ...services.value.cache, url: "" },
      search: { ...services.value.search, apiKey: "" },
    };
    readyResult.value = result;
    launchPhase.value = "ready";
  } catch (err) {
    launchPhase.value = "review";
    if (err instanceof AdminApiError) {
      if (err.status === 401) {
        handleUnauthorizedBounce();
        return;
      }
      if (err.code === "setup_closed" || err.code === "forbidden_origin") {
        await handleSetupClosedError();
        launchError.value =
          err.code === "setup_closed" ? t(locale.value, "setupClosedError") : err.message;
        return;
      }
      if (err.code === "two_factor_secret_required") {
        authSecretError.value = t(locale.value, "setupTwoFactorSecretRequiredError");
        secretDetailsOpen.value = true;
        await nextTick();
        authSecretInputRef.value?.focus();
        return;
      }
      if (err.status === 429) {
        launchError.value = formatRateLimit(err);
        return;
      }
      launchError.value = err.message || t(locale.value, "setupCompleteFailed");
    } else {
      launchError.value = t(locale.value, "setupCompleteFailed");
    }
  }
}

const progressSteps = computed<
  { num: SetupStep; code: string; label: string; skipped?: boolean }[]
>(() => [
  { num: 1, code: "01", label: t(locale.value, "setupStepStart") },
  { num: 2, code: "02", label: t(locale.value, "setupStepConnect") },
  { num: 3, code: "03", label: t(locale.value, "setupStepCreateSite"), skipped: reuse.value },
  {
    num: 4,
    code: "04",
    label: t(locale.value, reuse.value ? "setupStepReconnect" : "setupStepLaunch"),
  },
]);

const tokenCommand = computed(() => `cat ${props.initialState.tokenHintPath}`);
const adminHref = computed(() => readyResult.value?.nextAdminPath || "/admin/login");

function serviceTitle(key: ServiceKey) {
  return key === "database"
    ? t(locale.value, "setupServiceDb")
    : key === "cache"
      ? t(locale.value, "setupServiceCache")
      : t(locale.value, "setupServiceSearch");
}

function driverOptions(key: ServiceKey) {
  if (key === "database") {
    return [
      { value: "builtIn" as const, label: t(locale.value, "setupDriverSqliteDefault") },
      { value: "external" as const, label: t(locale.value, "setupDriverPostgres") },
    ];
  }
  if (key === "cache") {
    return [
      { value: "builtIn" as const, label: t(locale.value, "setupDriverMemoryDefault") },
      { value: "external" as const, label: t(locale.value, "setupDriverRedis") },
    ];
  }
  return [
    { value: "builtIn" as const, label: t(locale.value, "setupDriverMiniSearchDefault") },
    { value: "external" as const, label: t(locale.value, "setupDriverMeilisearch") },
  ];
}

const dbMethodOptions = computed(() => [
  { value: "url" as const, label: t(locale.value, "setupDbMethodUrl") },
  { value: "fields" as const, label: t(locale.value, "setupDbMethodFields") },
]);

function onSecretToggle(event: Event) {
  const target = event.currentTarget as HTMLDetailsElement;
  secretDetailsOpen.value = target.open;
}
</script>

<template>
  <ol
    class="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5 md:gap-2 list-none p-0 m-0 mb-5 md:mb-6"
    :aria-label="t(locale, 'setupProgressLabel')"
  >
    <li
      v-for="item in progressSteps"
      :key="item.num"
      class="group/step pt-1.5 pb-0.5 border-t border-hairline min-w-0 wrap-anywhere transition-[border-color] duration-[180ms] ease-out data-[completed]:border-secondary aria-[current]:border-secondary aria-[current]:border-t-2 aria-[current]:pt-[5px]"
      :aria-current="launchPhase !== 'ready' && step === item.num ? 'step' : undefined"
      :data-completed="
        (launchPhase === 'ready' || step > item.num) && !item.skipped ? '' : undefined
      "
    >
      <span class="block text-metadata font-sans font-ui-regular text-[11px]/[1.4] tabular-nums">
        {{ item.code }}{{ item.skipped ? ` · ${t(locale, "setupStepSkipped")}` : "" }}
      </span>
      <span
        class="block font-sans font-ui-medium text-[13px]/[1.45] text-metadata group-aria-[current]/step:text-ink group-aria-[current]/step:font-ui-semibold"
      >
        {{ item.label }}
      </span>
    </li>
  </ol>

  <section
    v-if="setupClosed"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, "setupReadyHeading") }}
      </h1>
    </div>
    <div class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid gap-4 content-start">
      <FeedbackNote tone="info">{{ t(locale, "setupClosedError") }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <LinkButton href="/admin/login" variant="primary" :external="true">
          {{ t(locale, "setupClosedSignInCta") }}
        </LinkButton>
      </div>
    </div>
  </section>

  <section
    v-else-if="launchPhase === 'ready'"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, "setupReadyHeading") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, reuse ? "setupReadyReuseDesc" : "setupReadyNewDesc") }}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <LinkButton :href="adminHref" variant="primary" :external="true">
        {{ t(locale, "setupBtnOpenAdmin") }}
      </LinkButton>
      <LinkButton href="/" :external="true">{{ t(locale, "setupBtnVisitHome") }}</LinkButton>
    </div>
  </section>

  <section
    v-else-if="launchPhase === 'launching'"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <h1
      id="setup-stage-title"
      class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
      tabindex="-1"
    >
      {{ t(locale, reuse ? "setupStepReconnect" : "setupStepLaunch") }}
    </h1>
    <div
      class="grid gap-2.5 p-5 bg-inset border border-hairline rounded-[2px]"
      role="status"
      aria-live="polite"
    >
      <div class="flex items-center gap-2.5 font-sans font-ui-semibold text-[15px]/[1.4]">
        <Icon :icon="LoaderCircle" :size="18" class="animate-spin" />
        <span>{{ t(locale, "setupPendingTitle") }}</span>
      </div>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "setupPendingDesc") }}
      </p>
    </div>
  </section>

  <form
    v-else-if="step === 1"
    class="grid gap-6 content-start min-w-0"
    novalidate
    @submit.prevent="handleTokenSubmit"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, "setupStepStart") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "setupTokenDesc") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <FormGroup
        :legend="t(locale, 'setupLangHeading')"
        :description="t(locale, reuse ? 'setupLangHintReuse' : 'setupLangHintNew')"
      >
        <div class="grid grid-cols-2 gap-3">
          <button
            type="button"
            class="grid gap-0.5 content-center text-start px-3.5 py-3 border border-hairline rounded-[2px] bg-paper text-secondary transition-colors duration-[180ms] ease-out hover:border-secondary hover:text-ink aria-[pressed=true]:bg-inset aria-[pressed=true]:border-ink aria-[pressed=true]:text-ink"
            :aria-pressed="locale === 'zh-CN'"
            @click="handleLanguageSelect('zh-CN')"
          >
            <strong class="font-sans font-ui-semibold text-[15px]/[1.4]">
              {{ t("zh-CN", "localeZh") }}
            </strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t("en", "localeOther") }}
            </span>
          </button>
          <button
            type="button"
            class="grid gap-0.5 content-center text-start px-3.5 py-3 border border-hairline rounded-[2px] bg-paper text-secondary transition-colors duration-[180ms] ease-out hover:border-secondary hover:text-ink aria-[pressed=true]:bg-inset aria-[pressed=true]:border-ink aria-[pressed=true]:text-ink"
            :aria-pressed="locale === 'en'"
            @click="handleLanguageSelect('en')"
          >
            <strong class="font-sans font-ui-semibold text-[15px]/[1.4]">
              {{ t("en", "localeEn") }}
            </strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t("zh-CN", "localeOther") }}
            </span>
          </button>
        </div>
      </FormGroup>

      <FormGroup :legend="t(locale, 'setupTokenField')">
        <FieldLine>
          <pre
            class="flex-[1_1_220px] min-w-0 max-w-full min-h-[42px] px-2.5 py-[9px] m-0 border border-hairline rounded-[2px] bg-inset text-ink whitespace-pre-wrap wrap-anywhere"
          ><code class="text-[13px]">{{ tokenCommand }}</code></pre>
          <Button @click="copyTokenCommand">
            <Icon :icon="Copy" :size="14" />
            {{ t(locale, "setupTokenCopyCmd") }}
          </Button>
        </FieldLine>

        <Field
          :label="t(locale, 'setupTokenField')"
          html-for="setup-token"
          required
          :hint="verifiedToken ? t(locale, 'setupTokenVerifiedHint') : undefined"
          :error="tokenError"
        >
          <FieldLine>
            <input
              ref="tokenInputRef"
              id="setup-token"
              v-model="tokenInput"
              :type="showToken ? 'text' : 'password'"
              autocomplete="off"
              :spellcheck="false"
              :placeholder="t(locale, 'setupTokenPlaceholder')"
              :disabled="tokenBusy"
              :aria-invalid="tokenError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-token', {
                  hint: Boolean(verifiedToken),
                  error: Boolean(tokenError),
                })
              "
              @input="tokenError && (tokenError = null)"
            >
            <Button
              variant="icon"
              :aria-label="t(locale, showToken ? 'setupTokenHide' : 'setupTokenShow')"
              @click="showToken = !showToken"
            >
              <Icon :icon="showToken ? EyeOff : Eye" :size="16" />
            </Button>
          </FieldLine>
        </Field>
      </FormGroup>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button type="submit" variant="primary" :disabled="tokenBusy">
        {{ tokenBusy ? t(locale, "setupBtnVerifying") : t(locale, "setupBtnVerifyContinue") }}
      </Button>
    </div>
  </form>

  <form
    v-else-if="step === 2"
    class="grid gap-6 content-start min-w-0"
    novalidate
    @submit.prevent="runInfraGateAndAdvance()"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, "setupStepConnect") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "setupInfraDesc") }}
      </p>
    </div>

    <div class="grid gap-3">
      <div
        v-for="key in SERVICE_KEYS"
        :key="key"
        class="border border-hairline rounded-[2px] px-3 py-3.5 md:px-4 min-w-0 grid gap-3 transition-colors duration-[180ms] ease-out"
      >
        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div class="flex-1 min-w-0 grid gap-0.5 content-start [&>*]:wrap-anywhere">
            <strong>{{ serviceTitle(key) }}</strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums wrap-anywhere">
              {{ getEffectiveDriverLabel(locale, props.initialState, services, key, true) }}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <ServiceStamp
              :tone="getServiceStampInfo(locale, props.initialState, services, key).tone"
            >
              {{ getServiceStampInfo(locale, props.initialState, services, key).label }}
            </ServiceStamp>
            <Button
              v-if="!props.initialState.lockedByEnv[key]"
              variant="quiet"
              :disabled="autoProbing || infraBusy"
              :aria-expanded="expandedServices[key] || isErrorProbeStatus(services[key].probe)"
              @click="
                expandedServices[key] = !(
                  expandedServices[key] || isErrorProbeStatus(services[key].probe)
                )
              "
            >
              {{
                t(
                  locale,
                  expandedServices[key] || isErrorProbeStatus(services[key].probe)
                    ? "setupServiceCollapse"
                    : "setupServiceCustomize",
                )
              }}
            </Button>
          </div>
        </div>

        <FeedbackNote
          v-if="getProbeFeedback(locale, services, key)"
          :tone="getProbeFeedback(locale, services, key)!.tone"
        >
          {{ getProbeFeedback(locale, services, key)!.message }}
        </FeedbackNote>

        <div
          v-if="props.initialState.lockedByEnv[key]"
          class="flex flex-wrap items-center gap-2 min-w-0"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums wrap-anywhere">
            {{ t(locale, "setupEnvManagedNotice") }}
          </span>
          <Button
            v-if="serviceNeedsProbe(props.initialState, services, key)"
            variant="quiet"
            :disabled="services[key].probe === 'testing' || infraBusy"
            @click="probeService(key)"
          >
            {{
              services[key].probe === "testing"
                ? t(locale, "setupBtnTesting")
                : t(locale, "setupBtnTestConnection")
            }}
          </Button>
        </div>

        <fieldset
          v-else-if="expandedServices[key] || isErrorProbeStatus(services[key].probe)"
          class="border-0 m-0 p-0 min-w-0 grid gap-3 pt-3 border-t border-hairline"
          :disabled="autoProbing || infraBusy || services[key].probe === 'testing'"
        >
          <SegmentedControl
            :group-id="`setup-driver-${key}`"
            :label="serviceTitle(key)"
            :model-value="services[key].driver"
            :options="driverOptions(key)"
            @update:model-value="(nextDriver) => updateService(key, { driver: nextDriver })"
          />

          <div
            v-if="key === 'database' && isServiceExternal(props.initialState, services, 'database')"
            class="grid gap-3"
          >
            <SegmentedControl
              group-id="setup-db-method"
              :label="t(locale, 'setupDbMethodLabel')"
              :model-value="services.database.method"
              :options="dbMethodOptions"
              @update:model-value="(method) => updateService('database', { method })"
            />

            <Field
              v-if="services.database.method === 'url'"
              :label="t(locale, 'setupFieldDbUrl')"
              html-for="setup-db-url"
              required
            >
              <input
                id="setup-db-url"
                type="url"
                autocomplete="off"
                :spellcheck="false"
                placeholder="postgresql://user:pass@host:5432/penria"
                :value="services.database.url"
                @input="
                  updateService('database', { url: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>

            <div
              v-else
              class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
            >
              <Field :label="t(locale, 'setupFieldHost')" html-for="setup-db-host" required>
                <input
                  id="setup-db-host"
                  autocomplete="off"
                  placeholder="127.0.0.1"
                  :value="services.database.host"
                  @input="
                    updateService('database', { host: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field :label="t(locale, 'setupFieldPort')" html-for="setup-db-port">
                <input
                  id="setup-db-port"
                  inputmode="numeric"
                  :placeholder="DEFAULT_POSTGRES_PORT"
                  :value="services.database.port"
                  @input="
                    updateService('database', { port: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field :label="t(locale, 'setupFieldDatabase')" html-for="setup-db-name" required>
                <input
                  id="setup-db-name"
                  autocomplete="off"
                  :value="services.database.database"
                  @input="
                    updateService('database', {
                      database: ($event.target as HTMLInputElement).value,
                    })
                  "
                >
              </Field>
              <Field :label="t(locale, 'setupFieldUser')" html-for="setup-db-user" required>
                <input
                  id="setup-db-user"
                  autocomplete="off"
                  :value="services.database.user"
                  @input="
                    updateService('database', { user: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field :label="t(locale, 'setupFieldPassword')" html-for="setup-db-password" required>
                <input
                  id="setup-db-password"
                  type="password"
                  autocomplete="off"
                  :value="services.database.password"
                  @input="
                    updateService('database', {
                      password: ($event.target as HTMLInputElement).value,
                    })
                  "
                >
              </Field>
              <Field :label="t(locale, 'setupFieldSslMode')" html-for="setup-db-ssl">
                <select
                  id="setup-db-ssl"
                  :value="services.database.ssl"
                  @change="
                    updateService('database', {
                      ssl: ($event.target as HTMLSelectElement).value as SslMode,
                    })
                  "
                >
                  <option v-for="m in SSL_MODES" :key="m" :value="m">{{ m }}</option>
                </select>
              </Field>
            </div>
          </div>

          <Field
            v-if="key === 'cache' && isServiceExternal(props.initialState, services, 'cache')"
            :label="t(locale, 'setupFieldRedisUrl')"
            html-for="setup-cache-url"
            required
          >
            <input
              id="setup-cache-url"
              type="url"
              autocomplete="off"
              :spellcheck="false"
              placeholder="redis://127.0.0.1:6379"
              :value="services.cache.url"
              @input="updateService('cache', { url: ($event.target as HTMLInputElement).value })"
            >
          </Field>

          <div
            v-if="key === 'search' && isServiceExternal(props.initialState, services, 'search')"
            class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
          >
            <Field
              :label="t(locale, 'setupFieldMeiliUrl')"
              html-for="setup-search-url"
              required
              span-all
            >
              <input
                id="setup-search-url"
                type="url"
                autocomplete="off"
                :spellcheck="false"
                placeholder="http://127.0.0.1:7700"
                :value="services.search.url"
                @input="updateService('search', { url: ($event.target as HTMLInputElement).value })"
              >
            </Field>
            <Field :label="t(locale, 'setupFieldMeiliKey')" html-for="setup-search-key">
              <input
                id="setup-search-key"
                type="password"
                autocomplete="off"
                :value="services.search.apiKey"
                @input="
                  updateService('search', { apiKey: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>
            <Field :label="t(locale, 'setupFieldMeiliIndex')" html-for="setup-search-index">
              <input
                id="setup-search-index"
                autocomplete="off"
                :placeholder="DEFAULT_MEILISEARCH_INDEX"
                :value="services.search.indexName"
                @input="
                  updateService('search', { indexName: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>
          </div>

          <div
            v-if="serviceNeedsProbe(props.initialState, services, key)"
            class="flex flex-wrap items-center gap-2 min-w-0"
          >
            <Button
              :disabled="autoProbing || services[key].probe === 'testing' || infraBusy"
              @click="probeService(key)"
            >
              {{
                services[key].probe === "testing"
                  ? t(locale, "setupBtnTesting")
                  : t(locale, "setupBtnTestConnection")
              }}
            </Button>
          </div>
        </fieldset>
      </div>
    </div>

    <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
      {{ tf(locale, "setupMediaLocalHint", { path: "/data/uploads" }) }}
    </p>
    <FieldError :message="infraError" />

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button :disabled="autoProbing || infraBusy" @click="step = 1">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(locale, "setupBtnBack") }}
      </Button>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button
          v-if="showUseDefaults"
          :disabled="autoProbing || infraBusy"
          @click="handleUseDefaults"
        >
          {{ t(locale, "setupBtnUseDefaults") }}
        </Button>
        <Button type="submit" variant="primary" :disabled="autoProbing || infraBusy">
          {{
            autoProbing || infraBusy ? t(locale, "setupBtnTesting") : t(locale, "setupBtnContinue")
          }}
        </Button>
      </div>
    </div>
  </form>

  <form
    v-else-if="step === 3"
    class="grid gap-6 content-start min-w-0"
    novalidate
    @submit.prevent="handleSiteSubmit"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, "setupStepCreateSite") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "setupSiteDesc") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <FormGroup :legend="t(locale, 'setupSiteGroupInfo')">
        <Field
          :label="t(locale, 'setupFieldSiteName')"
          html-for="setup-site-name"
          required
          :error="siteErrors.name"
        >
          <input
            id="setup-site-name"
            v-model="site.name"
            maxlength="80"
            required
            autocomplete="off"
            :aria-invalid="siteErrors.name ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('setup-site-name', { error: Boolean(siteErrors.name) })
            "
            @input="siteErrors.name && (siteErrors.name = undefined)"
          >
        </Field>

        <Field :label="t(locale, 'setupFieldTagline')" html-for="setup-site-tagline">
          <input id="setup-site-tagline" v-model="site.tagline" maxlength="100" autocomplete="off">
        </Field>
      </FormGroup>

      <FormGroup :legend="t(locale, 'setupAdminSubheading')">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field
            :label="t(locale, 'setupFieldAdminName')"
            html-for="setup-admin-name"
            required
            :error="siteErrors.adminName"
          >
            <input
              id="setup-admin-name"
              v-model="site.adminName"
              maxlength="48"
              required
              autocomplete="nickname"
              :aria-invalid="siteErrors.adminName ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-name', { error: Boolean(siteErrors.adminName) })
              "
              @input="siteErrors.adminName && (siteErrors.adminName = undefined)"
            >
          </Field>

          <Field
            :label="t(locale, 'setupFieldEmail')"
            html-for="setup-admin-email"
            required
            :error="siteErrors.email"
          >
            <input
              id="setup-admin-email"
              v-model="site.email"
              type="email"
              maxlength="254"
              required
              autocomplete="email"
              :aria-invalid="siteErrors.email ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-email', { error: Boolean(siteErrors.email) })
              "
              @input="siteErrors.email && (siteErrors.email = undefined)"
            >
          </Field>

          <Field
            :label="t(locale, 'setupFieldAdminPassword')"
            html-for="setup-admin-password"
            required
            :hint="t(locale, 'setupPasswordHint')"
            :error="siteErrors.password"
          >
            <input
              id="setup-admin-password"
              v-model="site.password"
              type="password"
              maxlength="128"
              required
              autocomplete="new-password"
              :aria-invalid="siteErrors.password ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-password', {
                  hint: true,
                  error: Boolean(siteErrors.password),
                })
              "
              @input="siteErrors.password && (siteErrors.password = undefined)"
            >
          </Field>

          <Field
            :label="t(locale, 'setupFieldConfirmPassword')"
            html-for="setup-admin-confirm"
            required
            :error="siteErrors.confirmPassword"
          >
            <input
              id="setup-admin-confirm"
              v-model="site.confirmPassword"
              type="password"
              maxlength="128"
              required
              autocomplete="new-password"
              :aria-invalid="siteErrors.confirmPassword ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-confirm', {
                  error: Boolean(siteErrors.confirmPassword),
                })
              "
              @input="siteErrors.confirmPassword && (siteErrors.confirmPassword = undefined)"
            >
          </Field>
        </div>
      </FormGroup>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button @click="step = 2">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(locale, "setupBtnBack") }}
      </Button>
      <Button type="submit" variant="primary">
        {{ t(locale, "setupBtnContinue") }}
      </Button>
    </div>
  </form>

  <form
    v-else
    class="grid gap-6 content-start min-w-0"
    novalidate
    @submit.prevent="handleLaunchSubmit"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(locale, reuse ? "setupStepReconnect" : "setupStepLaunch") }}
      </h1>
      <p v-if="reuse" class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "setupReviewReuseNotice") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <Field
        :label="t(locale, 'setupFieldBaseUrl')"
        html-for="setup-review-base"
        :required="!props.initialState.lockedByEnv.baseUrl"
        :hint="
          props.initialState.lockedByEnv.baseUrl
            ? t(locale, 'setupEnvManagedNotice')
            : hasDetectedBaseUrl
              ? t(locale, 'setupBaseUrlDetectedHint')
              : t(locale, 'setupBaseUrlManualHint')
        "
        :error="baseUrlError"
      >
        <input
          id="setup-review-base"
          v-model="site.baseUrl"
          type="url"
          placeholder="https://blog.example.com"
          autocomplete="off"
          :required="!props.initialState.lockedByEnv.baseUrl"
          :disabled="props.initialState.lockedByEnv.baseUrl"
          :aria-invalid="baseUrlError ? 'true' : undefined"
          :aria-describedby="
            getFieldDescribedBy('setup-review-base', {
              hint: true,
              error: Boolean(baseUrlError),
            })
          "
          @input="baseUrlError && (baseUrlError = null)"
        >
      </Field>

      <div class="grid gap-4 content-start">
        <p
          v-if="props.initialState.lockedByEnv.authSecret"
          class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
        >
          <strong>AUTH_SECRET</strong> · {{ t(locale, "setupSecretSourceEnv") }}
        </p>

        <template v-else-if="props.initialState.existingAuthSecretPresent">
          <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            <strong>AUTH_SECRET</strong> · {{ t(locale, "setupSecretSourceFile") }}
          </p>
          <details class="group/secret" :open="secretDetailsOpen" @toggle="onSecretToggle">
            <summary
              class="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] transition-colors duration-[160ms] ease-ink"
            >
              <Icon
                :icon="ChevronRight"
                :size="14"
                class="transition-transform duration-[160ms] ease-ink group-open/secret:rotate-90"
              />
              {{ t(locale, "setupReviewAuthSecretToggle") }}
            </summary>
            <div class="grid pt-2">
              <Field
                label="AUTH_SECRET"
                html-for="setup-auth-secret"
                :hint="t(locale, 'setupReviewAuthSecretHint')"
                :error="authSecretError"
              >
                <input
                  ref="authSecretInputRef"
                  id="setup-auth-secret"
                  v-model="authSecret"
                  type="password"
                  autocomplete="off"
                  :spellcheck="false"
                  :aria-invalid="authSecretError ? 'true' : undefined"
                  :aria-describedby="
                    getFieldDescribedBy('setup-auth-secret', {
                      hint: true,
                      error: Boolean(authSecretError),
                    })
                  "
                  @input="authSecretError && (authSecretError = null)"
                >
              </Field>
            </div>
          </details>
        </template>

        <div
          v-else-if="requiresManualSecret"
          class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid gap-4 content-start"
        >
          <FeedbackNote tone="warning">{{ t(locale, "setupReviewTwoFactorNotice") }}</FeedbackNote>
          <Field
            label="AUTH_SECRET"
            html-for="setup-auth-secret"
            required
            :hint="t(locale, 'setupSecretSourceManualRequired')"
            :error="authSecretError"
          >
            <input
              ref="authSecretInputRef"
              id="setup-auth-secret"
              v-model="authSecret"
              type="password"
              autocomplete="off"
              :spellcheck="false"
              required
              :aria-invalid="authSecretError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-auth-secret', {
                  hint: true,
                  error: Boolean(authSecretError),
                })
              "
              @input="authSecretError && (authSecretError = null)"
            >
          </Field>
        </div>

        <template v-else>
          <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            <strong>AUTH_SECRET</strong> · {{ t(locale, "setupSecretSourceAuto") }}
          </p>
          <details class="group/secret" :open="secretDetailsOpen" @toggle="onSecretToggle">
            <summary
              class="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] transition-colors duration-[160ms] ease-ink"
            >
              <Icon
                :icon="ChevronRight"
                :size="14"
                class="transition-transform duration-[160ms] ease-ink group-open/secret:rotate-90"
              />
              {{ t(locale, "setupReviewAuthSecretToggle") }}
            </summary>
            <div class="grid pt-2">
              <Field
                label="AUTH_SECRET"
                html-for="setup-auth-secret"
                :hint="t(locale, 'setupReviewAuthSecretHint')"
                :error="authSecretError"
              >
                <input
                  ref="authSecretInputRef"
                  id="setup-auth-secret"
                  v-model="authSecret"
                  type="password"
                  autocomplete="off"
                  :spellcheck="false"
                  :aria-invalid="authSecretError ? 'true' : undefined"
                  :aria-describedby="
                    getFieldDescribedBy('setup-auth-secret', {
                      hint: true,
                      error: Boolean(authSecretError),
                    })
                  "
                  @input="authSecretError && (authSecretError = null)"
                >
              </Field>
            </div>
          </details>
        </template>
      </div>

      <div class="grid gap-3 p-3.5 sm:px-5 sm:py-4 bg-inset border border-hairline rounded-[2px]">
        <dl class="m-0 p-0 divide-y divide-hairline">
          <div
            class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t(locale, "setupReviewDeployment") }}
            </dt>
            <dd class="m-0 wrap-anywhere">
              {{ t(locale, reuse ? "setupReviewModeReuse" : "setupReviewModeNew") }}
            </dd>
          </div>
          <div
            v-if="reuse && services.database.existingSite"
            class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t(locale, "setupReviewSite") }}
            </dt>
            <dd class="m-0 wrap-anywhere">
              <strong>{{ services.database.existingSite.title || "Penria" }}</strong>
              <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{
                  tf(locale, "setupReviewExistingStats", {
                    posts: services.database.existingSite.postCount,
                    admins: services.database.existingSite.adminCount,
                  })
                }}
              </div>
            </dd>
          </div>
          <template v-else>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(locale, "setupReviewSite") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                <strong>{{ site.name.trim() || "Penria" }}</strong>
                <div
                  v-if="site.tagline.trim()"
                  class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
                >
                  {{ site.tagline.trim() }}
                </div>
                <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                  {{ t(locale, site.defaultLocale === "en" ? "localeEn" : "localeZh") }}
                </div>
              </dd>
            </div>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(locale, "setupReviewAdmin") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                {{ site.adminName.trim() }} · {{ site.email.trim() }}
              </dd>
            </div>
          </template>
        </dl>

        <details class="group/svc">
          <summary
            class="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink font-sans font-ui-medium text-[13px]/[1.5] transition-colors duration-[160ms] ease-ink"
          >
            <Icon
              :icon="ChevronRight"
              :size="14"
              class="transition-transform duration-[160ms] ease-ink group-open/svc:rotate-90"
            />
            <span>{{ t(locale, "setupServiceSummaryToggle") }}</span>
          </summary>
          <dl class="m-0 p-0 mt-2 divide-y divide-hairline">
            <div
              v-for="key in SERVICE_KEYS"
              :key="key"
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ serviceTitle(key) }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                {{ getEffectiveDriverLabel(locale, props.initialState, services, key, true) }}{{
                  !props.initialState.lockedByEnv[key] && services[key].driver === "external"
                    ? ` · ${formatMaskedServiceEndpoint(key, services)}`
                    : ""
                }}
              </dd>
            </div>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(locale, "setupReviewLocalMedia") }}
              </dt>
              <dd class="m-0 wrap-anywhere">/data/uploads</dd>
            </div>
          </dl>
        </details>
      </div>
    </div>

    <FeedbackNote v-if="launchError" tone="error">{{ launchError }}</FeedbackNote>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button @click="step = reuse ? 2 : 3">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(locale, "setupBtnBack") }}
      </Button>
      <Button type="submit" variant="primary">
        {{ t(locale, reuse ? "setupBtnConnectExisting" : "setupBtnLaunch") }}
      </Button>
    </div>
  </form>
</template>
