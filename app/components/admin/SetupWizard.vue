<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { OpenSetupState, SetupCompleteResponse } from "#shared/schema";
import { useSiteStore } from "~/stores/site";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { isValidSchemeUrl } from "~/utils/format";
import SetupInfraStep from "./setup/SetupInfraStep.vue";
import SetupReviewStep from "./setup/SetupReviewStep.vue";
import SetupSiteAdminStep from "./setup/SetupSiteAdminStep.vue";
import SetupStatusView from "./setup/SetupStatusView.vue";
import SetupTokenStep from "./setup/SetupTokenStep.vue";
import {
  type LaunchPhase,
  type SetupStep,
  type SiteFieldErrors,
  validateSiteForm,
} from "./setup/types";
import { useSetupProbes } from "./setup/useSetupProbes";
import {
  buildCompletePayload,
  createInitialSiteState,
  hasAnyUserExternalService,
  hasSelectedDbTwoFactor,
  type SiteFormState,
  shouldReuseExistingSite,
} from "./setup-helpers";

const props = defineProps<{
  initialState: OpenSetupState;
}>();

const siteStore = useSiteStore();
const { locale } = storeToRefs(siteStore);
const { setLocale } = siteStore;

const step = ref<SetupStep>(1);
const setupClosed = ref(false);
const tokenInput = ref("");
const verifiedToken = ref("");
const tokenBusy = ref(false);
const tokenError = ref<string | null>(null);

const site = ref<SiteFormState>(createInitialSiteState(props.initialState, locale.value));
const siteErrors = ref<SiteFieldErrors>({});

const baseUrlError = ref<string | null>(null);
const authSecret = ref("");
const authSecretError = ref<string | null>(null);
const secretDetailsOpen = ref(false);
const launchError = ref<string | null>(null);
const launchPhase = ref<LaunchPhase>("review");
const readyResult = ref<SetupCompleteResponse | null>(null);

const tokenStepRef = ref<InstanceType<typeof SetupTokenStep> | null>(null);
const reviewStepRef = ref<InstanceType<typeof SetupReviewStep> | null>(null);
let focusTokenOnMount = false;

async function handleSetupClosedError(): Promise<boolean> {
  const fresh = await adminApi.getSetupState().catch(() => null);
  if (fresh && !fresh.setupRequired) {
    setupClosed.value = true;
    return true;
  }
  return false;
}

function formatRateLimit(err: AdminApiError) {
  return err.retryAfterSeconds
    ? tf(locale.value, "setupRateLimitedSeconds", { seconds: err.retryAfterSeconds })
    : t(locale.value, "authRateLimited");
}

function handleUnauthorizedBounce() {
  verifiedToken.value = "";
  resetProbes();
  launchPhase.value = "review";
  launchError.value = null;
  tokenError.value = t(locale.value, "setupTokenInvalidError");
  focusTokenOnMount = true;
  step.value = 1;
}

const {
  services,
  expandedServices,
  infraBusy,
  autoProbing,
  infraError,
  probeService,
  handleUpdateService,
  handleToggleExpand,
  runInfraGateAndAdvance,
  handleUseDefaults,
  resetProbes,
  wipeServiceSecrets,
} = useSetupProbes({
  initialState: () => props.initialState,
  locale,
  verifiedToken,
  step,
  onUnauthorized: handleUnauthorizedBounce,
  onSetupClosed: handleSetupClosedError,
  formatRateLimit,
});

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
const adminHref = computed(() => readyResult.value?.nextAdminPath || "/admin/login");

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

watch(tokenInput, (next) => {
  if (verifiedToken.value && next.trim() !== verifiedToken.value) {
    verifiedToken.value = "";
  }
});

watch([step, launchPhase, setupClosed], async ([nextStep, nextPhase, isClosed]) => {
  await nextTick();
  if (typeof window !== "undefined") {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  if (!isClosed && nextPhase === "review" && nextStep === 1 && focusTokenOnMount) {
    focusTokenOnMount = false;
    tokenStepRef.value?.focusToken();
    return;
  }
  if (!isClosed && nextPhase === "review" && nextStep === 4 && authSecretError.value) {
    return;
  }
  document.getElementById("setup-stage-title")?.focus({ preventScroll: true });
});

function handleLanguageSelect(nextLocale: Locale) {
  setLocale(nextLocale);
  site.value = { ...site.value, defaultLocale: nextLocale };
}

async function handleTokenSubmit() {
  if (tokenBusy.value || setupClosed.value) return;
  const trimmed = tokenInput.value.trim();
  if (!trimmed) {
    verifiedToken.value = "";
    tokenError.value = t(locale.value, "setupTokenEmptyError");
    tokenStepRef.value?.focusToken();
    return;
  }

  tokenBusy.value = true;
  tokenError.value = null;
  let shouldFocusToken = false;
  try {
    await adminApi.verifySetupToken(trimmed);
    verifiedToken.value = trimmed;
    step.value = 2;
  } catch (err) {
    verifiedToken.value = "";
    if (err instanceof AdminApiError) {
      if (err.code === "setup_closed" || err.code === "forbidden_origin") {
        const confirmedClosed = await handleSetupClosedError();
        if (!confirmedClosed) {
          tokenError.value =
            err.code === "setup_closed" ? t(locale.value, "loadFailed") : err.message;
        }
      } else if (err.status === 429) {
        tokenError.value = formatRateLimit(err);
      } else {
        tokenError.value = t(locale.value, "setupTokenInvalidError");
      }
    } else {
      tokenError.value = t(locale.value, "errorGeneric");
    }
    shouldFocusToken = !setupClosed.value;
  } finally {
    tokenBusy.value = false;
  }
  if (shouldFocusToken) {
    await nextTick();
    tokenStepRef.value?.focusToken();
  }
}

function handleSiteSubmit() {
  const { errors, firstInvalidId } = validateSiteForm(locale.value, site.value);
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
      reviewStepRef.value?.focusAuthSecret();
      return;
    }
    if (trimmedSecret.length > 0 && trimmedSecret.length < 32) {
      authSecretError.value = t(locale.value, "setupReviewAuthSecretLengthError");
      secretDetailsOpen.value = true;
      await nextTick();
      reviewStepRef.value?.focusAuthSecret();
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
    wipeServiceSecrets();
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
        const confirmedClosed = await handleSetupClosedError();
        if (!confirmedClosed) {
          launchError.value =
            err.code === "setup_closed" ? t(locale.value, "loadFailed") : err.message;
        }
        return;
      }
      if (err.code === "two_factor_secret_required") {
        authSecretError.value = t(locale.value, "setupTwoFactorSecretRequiredError");
        secretDetailsOpen.value = true;
        await nextTick();
        reviewStepRef.value?.focusAuthSecret();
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
</script>

<template>
  <ol
    class="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2.5 md:gap-2 list-none p-0 m-0 mb-5 md:mb-6"
    :aria-label="t(locale, 'setupProgressLabel')"
  >
    <li
      v-for="item in progressSteps"
      :key="item.num"
      class="group/step pt-1.5 pb-0.5 border-t border-hairline min-w-0 wrap-anywhere transition-[border-color] duration-theme ease-out data-[completed]:border-secondary aria-[current]:border-secondary aria-[current]:border-t-2 aria-[current]:pt-[5px]"
      :aria-current="launchPhase !== 'ready' && step === item.num ? 'step' : undefined"
      :data-completed="
        (launchPhase === 'ready' || step > item.num) && !item.skipped ? '' : undefined
      "
    >
      <span class="block text-metadata font-sans font-ui-regular text-micro/[1.4] tabular-nums">
        {{ item.code }}{{ item.skipped ? ` · ${t(locale, "setupStepSkipped")}` : "" }}
      </span>
      <span
        class="block font-sans font-ui-medium text-meta/[1.45] text-metadata group-aria-[current]/step:text-ink group-aria-[current]/step:font-ui-semibold"
      >
        {{ item.label }}
      </span>
    </li>
  </ol>

  <SetupStatusView
    v-if="setupClosed"
    :locale="locale"
    mode="closed"
    :reuse="reuse"
    :admin-href="adminHref"
  />
  <SetupStatusView
    v-else-if="launchPhase === 'ready'"
    :locale="locale"
    mode="ready"
    :reuse="reuse"
    :admin-href="adminHref"
  />
  <SetupStatusView
    v-else-if="launchPhase === 'launching'"
    :locale="locale"
    mode="launching"
    :reuse="reuse"
    :admin-href="adminHref"
  />

  <SetupTokenStep
    v-else-if="step === 1"
    ref="tokenStepRef"
    v-model:token-input="tokenInput"
    :locale="locale"
    :reuse="reuse"
    :token-hint-path="props.initialState.tokenHintPath"
    :verified-token="verifiedToken"
    :token-busy="tokenBusy"
    :token-error="tokenError"
    @select-locale="handleLanguageSelect"
    @clear-token-error="tokenError = null"
    @submit="handleTokenSubmit"
  />

  <SetupInfraStep
    v-else-if="step === 2"
    :locale="locale"
    :initial-state="props.initialState"
    :services="services"
    :expanded-services="expandedServices"
    :auto-probing="autoProbing"
    :infra-busy="infraBusy"
    :infra-error="infraError"
    :show-use-defaults="showUseDefaults"
    @toggle-expand="handleToggleExpand"
    @update-service="handleUpdateService"
    @probe="probeService"
    @back="step = 1"
    @use-defaults="handleUseDefaults"
    @submit="runInfraGateAndAdvance()"
  />

  <SetupSiteAdminStep
    v-else-if="step === 3"
    :locale="locale"
    :site="site"
    :errors="siteErrors"
    @update-site="(patch) => (site = { ...site, ...patch })"
    @clear-error="(field) => (siteErrors = { ...siteErrors, [field]: undefined })"
    @back="step = 2"
    @submit="handleSiteSubmit"
  />

  <SetupReviewStep
    v-else
    ref="reviewStepRef"
    v-model:auth-secret="authSecret"
    v-model:secret-details-open="secretDetailsOpen"
    :locale="locale"
    :initial-state="props.initialState"
    :services="services"
    :site="site"
    :reuse="reuse"
    :has-detected-base-url="hasDetectedBaseUrl"
    :requires-manual-secret="requiresManualSecret"
    :base-url-error="baseUrlError"
    :auth-secret-error="authSecretError"
    :launch-error="launchError"
    @update-base-url="(value) => (site = { ...site, baseUrl: value })"
    @clear-base-url-error="baseUrlError = null"
    @clear-auth-secret-error="authSecretError = null"
    @back="step = reuse ? 2 : 3"
    @submit="handleLaunchSubmit"
  />
</template>
