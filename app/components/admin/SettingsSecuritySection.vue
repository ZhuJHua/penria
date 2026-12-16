<script setup lang="ts">
import { Copy, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-vue-next";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { t, tf } from "#shared/i18n";
import type { ApiKeyScope } from "#shared/schema";
import {
  Button,
  Checkline,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SemanticStamp,
} from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import {
  AdminApiError,
  type AdminApiKeyItem,
  type AdminPasskeyItem,
  type AdminSecurityOverview,
  type AdminSessionItem,
  adminApi,
  type CreatedApiKeyItem,
} from "~/utils/admin-api";
import { authClient } from "~/utils/auth-client";
import {
  copyToClipboard,
  formatLocalDateTime,
  isPasskeyCancelledError,
  summarizeUserAgent,
} from "./format";
import QrCode from "./QrCode.vue";

const ALL_API_KEY_SCOPES = ["posts:read", "posts:write", "posts:force", "media:write"] as const;

function extractTotpSecret(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

function formatPermissions(permissions: Record<string, string[]> | null): string {
  if (!permissions) return "—";
  const parts: string[] = [];
  for (const [resource, actions] of Object.entries(permissions)) {
    for (const action of actions) {
      parts.push(`${resource}:${action}`);
    }
  }
  return parts.length > 0 ? parts.join(", ") : "—";
}

type SessionsState =
  | { status: "loading"; sessions: AdminSessionItem[] }
  | { status: "ready"; sessions: AdminSessionItem[] }
  | { status: "fresh_required"; sessions: AdminSessionItem[] }
  | { status: "error"; sessions: AdminSessionItem[]; message: string };

type OverviewState =
  | { status: "loading"; data: AdminSecurityOverview | null }
  | { status: "ready"; data: AdminSecurityOverview }
  | { status: "error"; data: AdminSecurityOverview | null; message: string };

interface ApiKeysState {
  status: "loading" | "ready" | "error";
  stale: boolean;
  keys: AdminApiKeyItem[];
  message: string;
}

const emit = defineEmits<{
  unauthorized: [];
}>();

const sessionState = authClient.useSession();
const { locale, toast } = useAdminLocale();

const sessionsState = ref<SessionsState>({ status: "loading", sessions: [] });
const overviewState = ref<OverviewState>({ status: "loading", data: null });
const apiKeysState = ref<ApiKeysState>({ status: "loading", stale: false, keys: [], message: "" });
let apiKeyReqSeq = 0;

const passwordOpen = ref(false);
const currentPassword = ref("");
const newPassword = ref("");
const confirmNewPassword = ref("");
const revokeOthersOnPassword = ref(true);
const passwordBusy = ref(false);
const passwordError = ref("");

const confirmRevokeSessions = ref(false);
const revokingSessions = ref(false);

const totpSetupOpen = ref(false);
const totpStep = ref<"password" | "verify" | "backup">("password");
const totpPassword = ref("");
const totpUri = ref("");
const totpCode = ref("");
const recoveryCodes = ref<string[]>([]);
const recoveryAck = ref(false);
const totpBusy = ref(false);
const totpError = ref("");

const totpPwRef = ref<HTMLInputElement | null>(null);
const totpCodeRef = ref<HTMLInputElement | null>(null);

const resetBackupOpen = ref(false);
const resetBackupStep = ref<"password" | "codes">("password");
const resetBackupPassword = ref("");
const resetBackupAck = ref(false);
const resetBackupBusy = ref(false);
const resetBackupError = ref("");

const disableTotpOpen = ref(false);
const disableTotpPassword = ref("");
const disableTotpBusy = ref(false);
const disableTotpError = ref("");

const addPasskeyOpen = ref(false);
const passkeyName = ref("");
const passkeyBusy = ref(false);
const passkeyNotice = ref<{ tone: "info" | "error"; message: string } | null>(null);
const removePasskeyTarget = ref<AdminPasskeyItem | null>(null);
const removingPasskey = ref(false);
const passkeyNameRef = ref<HTMLInputElement | null>(null);

const createKeyOpen = ref(false);
const keyName = ref("");
const keyScopes = ref<ApiKeyScope[]>(["posts:read", "posts:write"]);
const keyExpiresDays = ref("");
const createKeyBusy = ref(false);
const createKeyError = ref("");
const createdKey = ref<CreatedApiKeyItem | null>(null);
const revokeKeyTarget = ref<AdminApiKeyItem | null>(null);
const revokingKey = ref(false);

watch([totpSetupOpen, totpStep, totpBusy], async ([open, step, busy]) => {
  if (!open || busy) return;
  await nextTick();
  if (step === "password") totpPwRef.value?.focus();
  else if (step === "verify") totpCodeRef.value?.focus();
});

async function loadSessions() {
  sessionsState.value = { status: "loading", sessions: sessionsState.value.sessions };
  try {
    const res = await adminApi.listSessions();
    sessionsState.value = { status: "ready", sessions: res.sessions };
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    if (err instanceof AdminApiError && err.code === "fresh_session_required") {
      sessionsState.value = { status: "fresh_required", sessions: [] };
      return;
    }
    sessionsState.value = {
      status: "error",
      sessions: [],
      message: err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"),
    };
  }
}

async function loadOverview() {
  overviewState.value = { status: "loading", data: overviewState.value.data };
  try {
    const data = await adminApi.getSecurityOverview();
    overviewState.value = { status: "ready", data };
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    overviewState.value = {
      status: "error",
      data: overviewState.value.data,
      message: err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"),
    };
  }
}

async function loadApiKeys() {
  const seq = ++apiKeyReqSeq;
  apiKeysState.value = {
    ...apiKeysState.value,
    status: apiKeysState.value.keys.length > 0 ? apiKeysState.value.status : "loading",
    message: "",
  };
  try {
    const res = await adminApi.listApiKeys();
    if (seq !== apiKeyReqSeq) return;
    apiKeysState.value = { status: "ready", stale: false, keys: res.apiKeys, message: "" };
  } catch (err) {
    if (seq !== apiKeyReqSeq) return;
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    const message = err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
    apiKeysState.value = {
      status: apiKeysState.value.keys.length > 0 ? "ready" : "error",
      stale: apiKeysState.value.keys.length > 0,
      keys: apiKeysState.value.keys,
      message,
    };
  }
}

onMounted(() => {
  void Promise.allSettled([loadSessions(), loadOverview(), loadApiKeys()]);
});

function openPasswordDialog() {
  currentPassword.value = "";
  newPassword.value = "";
  confirmNewPassword.value = "";
  revokeOthersOnPassword.value = true;
  passwordError.value = "";
  passwordOpen.value = true;
}

async function handleChangePassword() {
  passwordError.value = "";
  if (newPassword.value.length < 8 || newPassword.value.length > 128) {
    passwordError.value = t(locale.value, "setupErrorPasswordLength");
    return;
  }
  if (newPassword.value !== confirmNewPassword.value) {
    passwordError.value = t(locale.value, "setupErrorPasswordMismatch");
    return;
  }
  passwordBusy.value = true;
  try {
    await adminApi.changePassword({
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
      revokeOtherSessions: revokeOthersOnPassword.value,
    });
    passwordOpen.value = false;
    currentPassword.value = "";
    newPassword.value = "";
    confirmNewPassword.value = "";
    toast(t(locale.value, "securityPasswordUpdated"), "success");
    if (revokeOthersOnPassword.value) void loadSessions();
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      passwordOpen.value = false;
      emit("unauthorized");
      return;
    }
    passwordError.value =
      err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
  } finally {
    passwordBusy.value = false;
  }
}

const otherSessionCount = computed(
  () => sessionsState.value.sessions.filter((s) => !s.current).length,
);

async function handleRevokeOtherSessions() {
  revokingSessions.value = true;
  try {
    await adminApi.revokeOtherSessions();
    confirmRevokeSessions.value = false;
    toast(t(locale.value, "saved"), "success");
    await loadSessions();
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      confirmRevokeSessions.value = false;
      emit("unauthorized");
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    revokingSessions.value = false;
  }
}

function openTotpSetup() {
  totpStep.value = "password";
  totpPassword.value = "";
  totpUri.value = "";
  totpCode.value = "";
  recoveryCodes.value = [];
  recoveryAck.value = false;
  totpError.value = "";
  totpSetupOpen.value = true;
}

async function handleTotpEnableStart() {
  totpError.value = "";
  if (!totpPassword.value) {
    totpError.value = t(locale.value, "authInvalidCredentials");
    return;
  }
  totpBusy.value = true;
  try {
    const result = await authClient.twoFactor.enable({ password: totpPassword.value });
    const data = result.data;
    if (result.error || !data || !("totpURI" in data) || !data.totpURI) {
      totpError.value = result.error?.message || t(locale.value, "authInvalidCredentials");
      return;
    }
    totpUri.value = data.totpURI;
    recoveryCodes.value = data.backupCodes ?? [];
    recoveryAck.value = false;
    totpPassword.value = "";
    totpStep.value = "verify";
  } catch (err) {
    totpError.value = err instanceof Error ? err.message : t(locale.value, "errorGeneric");
  } finally {
    totpBusy.value = false;
  }
}

async function handleTotpVerify() {
  totpError.value = "";
  const cleaned = totpCode.value.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) {
    totpError.value = t(locale.value, "authInvalidTotp");
    totpCodeRef.value?.focus();
    return;
  }
  totpBusy.value = true;
  try {
    const result = await authClient.twoFactor.verifyTotp({ code: cleaned });
    if (result.error) {
      totpError.value = result.error.message || t(locale.value, "authInvalidTotp");
      return;
    }
    await loadOverview();
    if (recoveryCodes.value.length > 0) {
      recoveryAck.value = false;
      totpStep.value = "backup";
    } else {
      totpSetupOpen.value = false;
    }
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    totpError.value = err instanceof Error ? err.message : t(locale.value, "authInvalidTotp");
  } finally {
    totpBusy.value = false;
  }
}

function openResetBackup() {
  resetBackupStep.value = "password";
  resetBackupPassword.value = "";
  recoveryCodes.value = [];
  resetBackupAck.value = false;
  resetBackupError.value = "";
  resetBackupOpen.value = true;
}

async function handleResetBackupCodes() {
  resetBackupError.value = "";
  resetBackupBusy.value = true;
  try {
    const result = await authClient.twoFactor.generateBackupCodes({
      password: resetBackupPassword.value,
    });
    if (result.error || !result.data?.backupCodes) {
      resetBackupError.value = result.error?.message || t(locale.value, "authInvalidCredentials");
      return;
    }
    recoveryCodes.value = result.data.backupCodes;
    resetBackupPassword.value = "";
    resetBackupAck.value = false;
    resetBackupStep.value = "codes";
    await loadOverview();
  } catch (err) {
    resetBackupError.value = err instanceof Error ? err.message : t(locale.value, "errorGeneric");
  } finally {
    resetBackupBusy.value = false;
  }
}

function openDisableTotp() {
  disableTotpPassword.value = "";
  disableTotpError.value = "";
  disableTotpOpen.value = true;
}

async function handleDisableTotp() {
  disableTotpError.value = "";
  disableTotpBusy.value = true;
  try {
    const result = await authClient.twoFactor.disable({ password: disableTotpPassword.value });
    if (result.error) {
      disableTotpError.value = result.error.message || t(locale.value, "authInvalidCredentials");
      return;
    }
    disableTotpOpen.value = false;
    disableTotpPassword.value = "";
    await loadOverview();
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    disableTotpError.value = err instanceof Error ? err.message : t(locale.value, "errorGeneric");
  } finally {
    disableTotpBusy.value = false;
  }
}

function openAddPasskey() {
  passkeyName.value = t(locale.value, "securityPasskeyDefaultName");
  passkeyNotice.value = null;
  addPasskeyOpen.value = true;
}

async function handleAddPasskey() {
  passkeyNotice.value = null;
  passkeyBusy.value = true;
  try {
    const result = await authClient.passkey.addPasskey({
      name: passkeyName.value.trim() || t(locale.value, "securityPasskeyDefaultName"),
    });
    if (result?.error) {
      if (isPasskeyCancelledError(result.error)) {
        passkeyNotice.value = {
          tone: "info",
          message: t(locale.value, "securityPasskeyCancelled"),
        };
        await nextTick();
        passkeyNameRef.value?.focus();
      } else {
        passkeyNotice.value = {
          tone: "error",
          message: result.error.message || t(locale.value, "authPasskeyFailed"),
        };
      }
      return;
    }
    addPasskeyOpen.value = false;
    await loadOverview();
    toast(t(locale.value, "securityPasskeyAdded"), "success");
  } catch (err) {
    if (isPasskeyCancelledError(err)) {
      passkeyNotice.value = { tone: "info", message: t(locale.value, "securityPasskeyCancelled") };
      await nextTick();
      passkeyNameRef.value?.focus();
    } else {
      passkeyNotice.value = {
        tone: "error",
        message: err instanceof Error ? err.message : t(locale.value, "authPasskeyFailed"),
      };
    }
  } finally {
    passkeyBusy.value = false;
  }
}

async function handleRemovePasskey() {
  if (!removePasskeyTarget.value) return;
  removingPasskey.value = true;
  try {
    const result = await authClient.passkey.deletePasskey({ id: removePasskeyTarget.value.id });
    if (result?.error) {
      toast(result.error.message || t(locale.value, "errorGeneric"), "error");
      return;
    }
    removePasskeyTarget.value = null;
    await loadOverview();
    toast(t(locale.value, "securityPasskeyRemoved"), "success");
  } catch (err) {
    toast(err instanceof Error ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    removingPasskey.value = false;
  }
}

function openCreateKey() {
  keyName.value = "";
  keyScopes.value = ["posts:read", "posts:write"];
  keyExpiresDays.value = "";
  createKeyError.value = "";
  createKeyOpen.value = true;
}

function toggleScope(scope: ApiKeyScope, checked: boolean) {
  keyScopes.value = checked
    ? [...new Set([...keyScopes.value, scope])]
    : keyScopes.value.filter((item) => item !== scope);
}

async function handleCreateApiKey() {
  createKeyError.value = "";
  const trimmedName = keyName.value.trim();
  if (!trimmedName || trimmedName.length > 32) {
    createKeyError.value = t(locale.value, "keyNameError");
    return;
  }
  if (keyScopes.value.length === 0) {
    createKeyError.value = t(locale.value, "keyScopesError");
    return;
  }
  const parsedDays = keyExpiresDays.value.trim() ? Number(keyExpiresDays.value.trim()) : null;
  if (
    parsedDays !== null &&
    (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365)
  ) {
    createKeyError.value = t(locale.value, "keyDaysError");
    return;
  }

  createKeyBusy.value = true;
  try {
    const res = await adminApi.createApiKey({
      name: trimmedName,
      scopes: keyScopes.value,
      expiresInDays: parsedDays,
    });
    createKeyOpen.value = false;
    createdKey.value = res.apiKey;
    void loadApiKeys();
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      createKeyOpen.value = false;
      emit("unauthorized");
      return;
    }
    createKeyError.value =
      err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
  } finally {
    createKeyBusy.value = false;
  }
}

async function handleRevokeApiKey() {
  if (!revokeKeyTarget.value) return;
  revokingKey.value = true;
  try {
    await adminApi.deleteApiKey(revokeKeyTarget.value.id);
    revokeKeyTarget.value = null;
    toast(t(locale.value, "securityApiKeyRevoked"), "success");
    await loadApiKeys();
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      revokeKeyTarget.value = null;
      emit("unauthorized");
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    revokingKey.value = false;
  }
}

async function handleCopyText(text: string) {
  const ok = await copyToClipboard(text);
  toast(ok ? t(locale.value, "copied") : t(locale.value, "copyFailed"), ok ? "success" : "warning");
}

const overview = computed(() => overviewState.value.data);
const totpSecret = computed(() => extractTotpSecret(totpUri.value));
const totpDialogTitle = computed(() =>
  totpStep.value === "password"
    ? t(locale.value, "securityTotpStepPassword")
    : totpStep.value === "verify"
      ? t(locale.value, "securityTotpStepScan")
      : t(locale.value, "securityTotpStepRecovery"),
);
</script>

<template>
  <section
    id="account-security"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-[180ms] ease-out scroll-mt-[calc(var(--header-height)+var(--settings-bar-height,0px)+12px)] lg:scroll-mt-[calc(var(--header-height)+16px)] focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-security-heading"
  >
    <h2
      id="settings-security-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupSecurity") }}
    </h2>

    <div class="py-3.5 border-b border-hairline">
      <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
        {{ t(locale, "securityPasswordTitle") }}
      </h3>
      <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
        <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ sessionState.data?.user.email ?? "—" }}
        </span>
        <Button @click="openPasswordDialog">{{ t(locale, "securityChangePassword") }}</Button>
      </div>
    </div>

    <div class="py-3.5 border-b border-hairline">
      <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
        {{ t(locale, "securitySessionsTitle") }}
      </h3>
      <p
        v-if="sessionsState.status === 'loading' && sessionsState.sessions.length === 0"
        class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
      >
        {{ t(locale, "loading") }}
      </p>
      <FeedbackNote v-else-if="sessionsState.status === 'fresh_required'" tone="info">
        {{ t(locale, "securityFreshSessionRequired") }}
      </FeedbackNote>
      <div v-else-if="sessionsState.status === 'error'" class="grid gap-4 content-start">
        <FeedbackNote tone="error">{{ sessionsState.message }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadSessions">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div v-else class="divide-y divide-hairline">
        <div
          v-for="item in sessionsState.sessions"
          :key="item.id"
          class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
        >
          <div>
            <div>{{ summarizeUserAgent(item.userAgent, locale) }}</div>
            <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ formatLocalDateTime(item.createdAt, locale) }}
            </div>
          </div>
          <SemanticStamp v-if="item.current" tone="success">
            {{ t(locale, "securityCurrentDevice") }}
          </SemanticStamp>
          <span v-else class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ t(locale, "securityOtherDevice") }}
          </span>
        </div>
        <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ otherSessionCount === 0 ? t(locale, "securityNoOtherSessions") : "" }}
          </span>
          <Button v-if="otherSessionCount > 0" tone="error" @click="confirmRevokeSessions = true">
            {{ t(locale, "securitySignOutOthers") }}
          </Button>
        </div>
      </div>
    </div>

    <div class="py-3.5 border-b border-hairline">
      <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
        {{ t(locale, "securityTotpTitle") }}
      </h3>
      <p
        v-if="overviewState.status === 'loading' && !overview"
        class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
      >
        {{ t(locale, "loading") }}
      </p>
      <div
        v-else-if="overviewState.status === 'error' && !overview"
        class="grid gap-4 content-start"
      >
        <FeedbackNote tone="error">{{ overviewState.message }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadOverview">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div
        v-else-if="overview?.twoFactorEnabled"
        class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
      >
        <SemanticStamp tone="success">
          {{
            overview.backupCodeCount > 0
              ? tf(locale, "securityTotpEnabled", { count: overview.backupCodeCount })
              : t(locale, "securityTotpEnabledSimple")
          }}
        </SemanticStamp>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="openResetBackup">{{ t(locale, "securityTotpResetRecovery") }}</Button>
          <Button tone="error" @click="openDisableTotp">
            {{ t(locale, "securityTotpDisable") }}
          </Button>
        </div>
      </div>
      <div v-else class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
        <SemanticStamp tone="info">{{ t(locale, "securityTotpDisabled") }}</SemanticStamp>
        <Button variant="primary" @click="openTotpSetup">
          <Icon :icon="ShieldCheck" :size="14" />
          <span>{{ t(locale, "securityTotpSetup") }}</span>
        </Button>
      </div>
    </div>

    <div class="py-3.5 border-b border-hairline">
      <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
        {{ t(locale, "securityPasskeysTitle") }}
      </h3>
      <p
        v-if="overviewState.status === 'loading' && !overview"
        class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
      >
        {{ t(locale, "loading") }}
      </p>
      <div
        v-else-if="overviewState.status === 'error' && !overview"
        class="grid gap-4 content-start"
      >
        <FeedbackNote tone="error">{{ t(locale, "securityPasskeyLoadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadOverview">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div v-else class="divide-y divide-hairline">
        <template v-if="overview && overview.passkeys.length > 0">
          <div
            v-for="pk in overview.passkeys"
            :key="pk.id"
            class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
          >
            <div>
              <div>{{ pk.name || t(locale, "securityPasskeyDefaultName") }}</div>
              <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ pk.deviceType }}{{ pk.backedUp ? " · synced" : "" }}{{
                  pk.createdAt ? ` · ${formatLocalDateTime(pk.createdAt, locale)}` : ""
                }}
              </div>
            </div>
            <Button tone="error" @click="removePasskeyTarget = pk">
              <Icon :icon="Trash2" :size="14" />
              <span>{{ t(locale, "remove") }}</span>
            </Button>
          </div>
        </template>
        <p v-else class="py-2 text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityPasskeysEmpty") }}
        </p>
        <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
          <span />
          <Button @click="openAddPasskey">
            <Icon :icon="KeyRound" :size="14" />
            <span>{{ t(locale, "securityAddPasskey") }}</span>
          </Button>
        </div>
      </div>
    </div>

    <div class="py-3.5">
      <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
        {{ t(locale, "securityApiKeysTitle") }}
      </h3>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "securityApiKeysDesc") }}
      </p>

      <div
        v-if="apiKeysState.stale"
        class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
      >
        <FeedbackNote tone="warning">{{ apiKeysState.message }}</FeedbackNote>
        <Button @click="loadApiKeys">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>

      <p
        v-if="apiKeysState.status === 'loading'"
        class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
      >
        {{ t(locale, "loading") }}
      </p>
      <div v-else-if="apiKeysState.status === 'error'" class="grid gap-4 content-start mt-2">
        <FeedbackNote tone="error">{{ apiKeysState.message }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadApiKeys">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div v-else class="divide-y divide-hairline">
        <template v-if="apiKeysState.keys.length > 0">
          <div
            v-for="item in apiKeysState.keys"
            :key="item.id"
            class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
          >
            <div>
              <div>
                <strong>{{ item.name }}</strong>
                {{ " " }}
                <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                  <code>{{ item.prefix }}{{ item.start }}…</code>
                </span>
              </div>
              <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ formatPermissions(item.permissions) }} ·
                {{ formatLocalDateTime(item.createdAt, locale) }}{{
                  item.expiresAt ? ` · exp ${formatLocalDateTime(item.expiresAt, locale)}` : ""
                }}
              </div>
            </div>
            <Button tone="error" @click="revokeKeyTarget = item">
              {{ t(locale, "securityApiKeyRevoke") }}
            </Button>
          </div>
        </template>
        <p v-else class="py-2 text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityApiKeysEmpty") }}
        </p>
        <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
          <span />
          <Button @click="openCreateKey">
            <Icon :icon="Plus" :size="14" />
            <span>{{ t(locale, "securityCreateApiKey") }}</span>
          </Button>
        </div>
      </div>
    </div>

    <Dialog
      id="dialog-change-password"
      :open="passwordOpen"
      :dismissible="!passwordBusy"
      :title="t(locale, 'securityChangePassword')"
      @close="!passwordBusy && (passwordOpen = false)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleChangePassword">
        <FeedbackNote v-if="passwordError" tone="error">{{ passwordError }}</FeedbackNote>
        <Field :label="t(locale, 'securityCurrentPassword')" html-for="pw-current" required>
          <input
            id="pw-current"
            v-model="currentPassword"
            type="password"
            autocomplete="current-password"
            :disabled="passwordBusy"
          >
        </Field>
        <Field
          :label="t(locale, 'securityNewPassword')"
          html-for="pw-new"
          :hint="t(locale, 'setupPasswordHint')"
          required
        >
          <input
            id="pw-new"
            v-model="newPassword"
            type="password"
            autocomplete="new-password"
            :disabled="passwordBusy"
            :aria-describedby="getFieldDescribedBy('pw-new', { hint: true })"
          >
        </Field>
        <Field :label="t(locale, 'securityConfirmNewPassword')" html-for="pw-confirm" required>
          <input
            id="pw-confirm"
            v-model="confirmNewPassword"
            type="password"
            autocomplete="new-password"
            :disabled="passwordBusy"
          >
        </Field>
        <Checkline
          v-model="revokeOthersOnPassword"
          :label="t(locale, 'securityRevokeOthers')"
          :disabled="passwordBusy"
        />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="passwordBusy">
            {{ passwordBusy ? t(locale, "saving") : t(locale, "securitySavePassword") }}
          </Button>
          <Button type="button" :disabled="passwordBusy" @click="passwordOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <ConfirmDialog
      :open="confirmRevokeSessions"
      :title="t(locale, 'securitySignOutOthers')"
      :message="t(locale, 'securitySignOutOthersConfirm')"
      :confirm-label="t(locale, 'securitySignOutOthers')"
      destructive
      :busy="revokingSessions"
      @close="confirmRevokeSessions = false"
      @confirm="handleRevokeOtherSessions"
    />

    <Dialog
      id="dialog-totp-setup"
      :open="totpSetupOpen"
      :dismissible="!totpBusy && (totpStep !== 'backup' || recoveryAck)"
      :title="totpDialogTitle"
      @close="if (!totpBusy && (totpStep !== 'backup' || recoveryAck)) totpSetupOpen = false;"
    >
      <form
        v-if="totpStep === 'password'"
        class="grid gap-4 content-start"
        novalidate
        @submit.prevent="handleTotpEnableStart"
      >
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityTotpConfirmPasswordHint") }}
        </p>
        <Field
          :label="t(locale, 'authPassword')"
          html-for="totp-enable-pw"
          required
          :error="totpError || undefined"
        >
          <input
            id="totp-enable-pw"
            ref="totpPwRef"
            v-model="totpPassword"
            type="password"
            autocomplete="current-password"
            :disabled="totpBusy"
            :aria-invalid="totpError ? 'true' : undefined"
            :aria-describedby="getFieldDescribedBy('totp-enable-pw', { error: Boolean(totpError) })"
            @input="totpError && (totpError = '')"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="totpBusy">
            {{ totpBusy ? t(locale, "authVerifying") : t(locale, "confirm") }}
          </Button>
          <Button type="button" :disabled="totpBusy" @click="totpSetupOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>

      <form
        v-else-if="totpStep === 'verify'"
        class="grid gap-4 content-start"
        novalidate
        @submit.prevent="handleTotpVerify"
      >
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityTotpQrHint") }}
        </p>
        <QrCode :value="totpUri" :label="t(locale, 'securityTotpTitle')" />
        <details v-if="totpSecret">
          <summary
            class="inline-flex items-center gap-1.5 min-h-[30px] text-[13px]/[1.65] font-sans font-ui-medium text-metadata hover:text-ink transition-colors duration-[160ms] ease-ink"
          >
            {{ t(locale, "securityTotpManualKeyToggle") }}
          </summary>
          <div class="flex flex-wrap items-center gap-2 min-w-0 mt-2">
            <code class="font-mono font-normal text-[14px]/[1.55] select-all">
              {{ totpSecret }}
            </code>
            <Button type="button" @click="handleCopyText(totpSecret)">
              <Icon :icon="Copy" :size="14" />
              <span>{{ t(locale, "copy") }}</span>
            </Button>
          </div>
        </details>
        <Field
          :label="t(locale, 'authTotpCode')"
          html-for="totp-verify-code"
          required
          :error="totpError || undefined"
        >
          <input
            id="totp-verify-code"
            ref="totpCodeRef"
            v-model="totpCode"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            placeholder="000000"
            :disabled="totpBusy"
            :aria-invalid="totpError ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('totp-verify-code', { error: Boolean(totpError) })
            "
            @input="totpError && (totpError = '')"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="totpBusy">
            {{ totpBusy ? t(locale, "authVerifying") : t(locale, "securityTotpConfirmBtn") }}
          </Button>
          <Button type="button" :disabled="totpBusy" @click="totpSetupOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>

      <div v-else class="grid gap-4 content-start">
        <FeedbackNote tone="warning">{{ t(locale, "securityRecoveryDesc") }}</FeedbackNote>
        <div
          class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-start"
        >
          <code
            v-for="code in recoveryCodes"
            :key="code"
            class="font-mono font-normal text-[14px]/[1.55] select-all"
          >
            {{ code }}
          </code>
        </div>
        <Checkline v-model="recoveryAck" :label="t(locale, 'securityRecoveryAckLabel')" />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="handleCopyText(recoveryCodes.join('\n'))">
            <Icon :icon="Copy" :size="14" />
            <span>{{ t(locale, "securityCopyAllRecovery") }}</span>
          </Button>
          <Button variant="primary" :disabled="!recoveryAck" @click="totpSetupOpen = false">
            {{ t(locale, "done") }}
          </Button>
        </div>
      </div>
    </Dialog>

    <Dialog
      id="dialog-totp-reset-backup"
      :open="resetBackupOpen"
      :dismissible="!resetBackupBusy && (resetBackupStep !== 'codes' || resetBackupAck)"
      :title="
        resetBackupStep === 'codes'
          ? t(locale, 'securityRecoveryTitle')
          : t(locale, 'securityTotpResetRecovery')
      "
      @close="
        if (!resetBackupBusy && (resetBackupStep !== 'codes' || resetBackupAck))
          resetBackupOpen = false;
      "
    >
      <form
        v-if="resetBackupStep === 'password'"
        class="grid gap-4 content-start"
        novalidate
        @submit.prevent="handleResetBackupCodes"
      >
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityTotpResetRecoveryConfirm") }}
        </p>
        <Field
          :label="t(locale, 'authPassword')"
          html-for="totp-reset-pw"
          required
          :error="resetBackupError || undefined"
        >
          <input
            id="totp-reset-pw"
            v-model="resetBackupPassword"
            type="password"
            autocomplete="current-password"
            :disabled="resetBackupBusy"
            :aria-invalid="resetBackupError ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('totp-reset-pw', { error: Boolean(resetBackupError) })
            "
            @input="resetBackupError && (resetBackupError = '')"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="resetBackupBusy">
            {{ resetBackupBusy ? t(locale, "saving") : t(locale, "confirm") }}
          </Button>
          <Button type="button" :disabled="resetBackupBusy" @click="resetBackupOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>

      <div v-else class="grid gap-4 content-start">
        <FeedbackNote tone="warning">{{ t(locale, "securityRecoveryDesc") }}</FeedbackNote>
        <div
          class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-start"
        >
          <code
            v-for="code in recoveryCodes"
            :key="code"
            class="font-mono font-normal text-[14px]/[1.55] select-all"
          >
            {{ code }}
          </code>
        </div>
        <Checkline v-model="resetBackupAck" :label="t(locale, 'securityRecoveryAckLabel')" />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="handleCopyText(recoveryCodes.join('\n'))">
            <Icon :icon="Copy" :size="14" />
            <span>{{ t(locale, "securityCopyAllRecovery") }}</span>
          </Button>
          <Button variant="primary" :disabled="!resetBackupAck" @click="resetBackupOpen = false">
            {{ t(locale, "done") }}
          </Button>
        </div>
      </div>
    </Dialog>

    <Dialog
      id="dialog-totp-disable"
      :open="disableTotpOpen"
      :dismissible="!disableTotpBusy"
      :title="t(locale, 'securityTotpDisable')"
      @close="!disableTotpBusy && (disableTotpOpen = false)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleDisableTotp">
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "securityTotpDisableConfirm") }}
        </p>
        <Field
          :label="t(locale, 'authPassword')"
          html-for="totp-disable-pw"
          required
          :error="disableTotpError || undefined"
        >
          <input
            id="totp-disable-pw"
            v-model="disableTotpPassword"
            type="password"
            autocomplete="current-password"
            :disabled="disableTotpBusy"
            :aria-invalid="disableTotpError ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('totp-disable-pw', { error: Boolean(disableTotpError) })
            "
            @input="disableTotpError && (disableTotpError = '')"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" tone="error" :disabled="disableTotpBusy">
            {{ disableTotpBusy ? t(locale, "saving") : t(locale, "securityTotpDisable") }}
          </Button>
          <Button type="button" :disabled="disableTotpBusy" @click="disableTotpOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <Dialog
      id="dialog-add-passkey"
      :open="addPasskeyOpen"
      :dismissible="!passkeyBusy"
      initial-focus-selector="#passkey-name"
      :title="t(locale, 'securityAddPasskey')"
      @close="!passkeyBusy && (addPasskeyOpen = false)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleAddPasskey">
        <FeedbackNote v-if="passkeyNotice" :tone="passkeyNotice.tone">
          {{ passkeyNotice.message }}
        </FeedbackNote>
        <Field :label="t(locale, 'securityPasskeyDeviceName')" html-for="passkey-name">
          <input
            id="passkey-name"
            ref="passkeyNameRef"
            v-model="passkeyName"
            type="text"
            maxlength="64"
            :disabled="passkeyBusy"
            @input="passkeyNotice && (passkeyNotice = null)"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="passkeyBusy">
            {{
              passkeyBusy ? t(locale, "authPasskeyPending") : t(locale, "securityPasskeyConfirmAdd")
            }}
          </Button>
          <Button type="button" :disabled="passkeyBusy" @click="addPasskeyOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <ConfirmDialog
      :open="removePasskeyTarget !== null"
      :title="t(locale, 'securityPasskeyRemoveTitle')"
      :message="t(locale, 'securityPasskeyRemoveConfirm')"
      :confirm-label="t(locale, 'remove')"
      destructive
      :busy="removingPasskey"
      @close="removePasskeyTarget = null"
      @confirm="handleRemovePasskey"
    />

    <Dialog
      id="dialog-create-api-key"
      :open="createKeyOpen"
      :dismissible="!createKeyBusy"
      :title="t(locale, 'securityCreateApiKey')"
      @close="!createKeyBusy && (createKeyOpen = false)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleCreateApiKey">
        <FeedbackNote v-if="createKeyError" tone="error">{{ createKeyError }}</FeedbackNote>
        <Field :label="t(locale, 'securityApiKeyName')" html-for="apikey-name" required>
          <input
            id="apikey-name"
            v-model="keyName"
            type="text"
            maxlength="32"
            :disabled="createKeyBusy"
          >
        </Field>
        <fieldset class="px-3 py-2.5 border border-hairline rounded-[2px] m-0 min-w-0">
          <legend class="px-1 inline-flex items-center text-[14px] text-secondary font-ui-medium">
            {{ t(locale, "securityApiKeyScopes") }}
          </legend>
          <div
            class="grid gap-2.5 content-start mt-1 [&_label]:min-h-[30px] [&_label]:pr-2 [&_label]:wrap-anywhere"
          >
            <Checkline
              v-for="scope in ALL_API_KEY_SCOPES"
              :key="scope"
              :label="`${t(locale, `scope_${scope}`)} (${scope})`"
              :model-value="keyScopes.includes(scope)"
              :disabled="createKeyBusy"
              @update:model-value="(checked) => toggleScope(scope, checked)"
            />
          </div>
        </fieldset>
        <Field :label="t(locale, 'securityApiKeyExpires')" html-for="apikey-expires">
          <input
            id="apikey-expires"
            v-model="keyExpiresDays"
            type="number"
            min="1"
            max="365"
            step="1"
            :disabled="createKeyBusy"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="createKeyBusy">
            {{ createKeyBusy ? t(locale, "saving") : t(locale, "securityApiKeyGenerate") }}
          </Button>
          <Button type="button" :disabled="createKeyBusy" @click="createKeyOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <Dialog
      id="dialog-created-api-key"
      :open="createdKey !== null"
      :title="t(locale, 'securityApiKeyCreatedTitle')"
      @close="createdKey = null"
    >
      <div v-if="createdKey" class="grid gap-4 content-start">
        <FeedbackNote tone="warning">{{ t(locale, "securityApiKeyCreatedNotice") }}</FeedbackNote>
        <Field :label="t(locale, 'textToCopy')" html-for="created-apikey-value">
          <input
            id="created-apikey-value"
            type="text"
            readonly
            :value="createdKey.key"
            class="font-mono font-normal text-[14px]/[1.55] select-all"
            @focus="($event.target as HTMLInputElement).select()"
          >
        </Field>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button variant="primary" @click="handleCopyText(createdKey.key)">
            <Icon :icon="Copy" :size="14" />
            <span>{{ t(locale, "securityApiKeyCopy") }}</span>
          </Button>
          <Button @click="createdKey = null">{{ t(locale, "close") }}</Button>
        </div>
      </div>
    </Dialog>

    <ConfirmDialog
      :open="revokeKeyTarget !== null"
      :title="t(locale, 'securityApiKeyRevoke')"
      :message="tf(locale, 'securityApiKeyRevokeConfirm', { name: revokeKeyTarget?.name ?? '' })"
      :confirm-label="t(locale, 'securityApiKeyRevoke')"
      destructive
      :busy="revokingKey"
      @close="revokeKeyTarget = null"
      @confirm="handleRevokeApiKey"
    />
  </section>
</template>
