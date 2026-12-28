<script setup lang="ts">
import { ChevronRight, Copy, RefreshCw, ShieldCheck } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { t, tf } from "#shared/i18n/admin";
import {
  Button,
  Dialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SemanticStamp,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { authClient } from "~/utils/auth-client";
import { copyToClipboard } from "../format";
import QrCode from "../QrCode.vue";
import RecoveryCodesPanel from "./RecoveryCodesPanel.vue";
import { extractTotpSecret, type OverviewState } from "./types";

const props = defineProps<{
  overviewState: OverviewState;
  reloadOverview: () => Promise<void>;
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const totpSetupOpen = ref(false);
const totpStep = ref<"password" | "verify" | "backup">("password");
const totpPassword = ref("");
const totpUri = ref("");
const totpCode = ref("");
const recoveryCodes = ref<string[]>([]);
const recoveryAck = ref(false);
const totpBusy = ref(false);
const totpError = ref("");
const totpDialogFeedback = ref<DialogFeedback | null>(null);

const totpPwRef = ref<HTMLInputElement | null>(null);
const totpCodeRef = ref<HTMLInputElement | null>(null);

const resetBackupOpen = ref(false);
const resetBackupStep = ref<"password" | "codes">("password");
const resetBackupPassword = ref("");
const resetBackupAck = ref(false);
const resetBackupBusy = ref(false);
const resetBackupError = ref("");
const resetDialogFeedback = ref<DialogFeedback | null>(null);

const disableTotpOpen = ref(false);
const disableTotpPassword = ref("");
const disableTotpBusy = ref(false);
const disableTotpError = ref("");

watch([totpSetupOpen, totpStep, totpBusy], async ([open, step, busy]) => {
  if (!open || busy) return;
  await nextTick();
  if (step === "password") totpPwRef.value?.focus();
  else if (step === "verify") totpCodeRef.value?.focus();
});

const overview = computed(() => props.overviewState.data);
const totpSecret = computed(() => extractTotpSecret(totpUri.value));
const totpDialogTitle = computed(() =>
  totpStep.value === "password"
    ? t(locale.value, "securityTotpStepPassword")
    : totpStep.value === "verify"
      ? t(locale.value, "securityTotpStepScan")
      : t(locale.value, "securityTotpStepRecovery"),
);

function openTotpSetup() {
  totpStep.value = "password";
  totpPassword.value = "";
  totpUri.value = "";
  totpCode.value = "";
  recoveryCodes.value = [];
  recoveryAck.value = false;
  totpError.value = "";
  totpDialogFeedback.value = null;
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
    totpDialogFeedback.value = null;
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
    await props.reloadOverview();
    totpDialogFeedback.value = null;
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
  resetDialogFeedback.value = null;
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
    await props.reloadOverview();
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
    await props.reloadOverview();
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    disableTotpError.value = err instanceof Error ? err.message : t(locale.value, "errorGeneric");
  } finally {
    disableTotpBusy.value = false;
  }
}

async function handleCopyText(text: string, target: "totp" | "reset") {
  const ok = await copyToClipboard(text);
  const feedback: DialogFeedback = {
    tone: ok ? "success" : "info",
    message: t(locale.value, ok ? "copied" : "copyFailed"),
  };
  if (target === "totp") totpDialogFeedback.value = feedback;
  else resetDialogFeedback.value = feedback;
}
</script>

<template>
  <div class="py-3.5 border-b border-hairline">
    <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
      {{ t(locale, "securityTotpTitle") }}
    </h3>
    <p
      v-if="props.overviewState.status === 'loading' && !overview"
      class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
    >
      {{ t(locale, "loading") }}
    </p>
    <div
      v-else-if="props.overviewState.status === 'error' && !overview"
      class="grid gap-4 content-start"
    >
      <FeedbackNote tone="error">{{ props.overviewState.message }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button @click="props.reloadOverview()">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>
    </div>
    <template v-else>
      <div v-if="props.overviewState.status === 'error'" class="mb-2 grid gap-3 content-start">
        <FeedbackNote tone="error">{{ props.overviewState.message }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="props.reloadOverview()">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div
        v-if="overview?.twoFactorEnabled"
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
    </template>
  </div>

  <Dialog
    id="dialog-totp-setup"
    :open="totpSetupOpen"
    :dismissible="!totpBusy && (totpStep !== 'backup' || recoveryAck)"
    :title="totpDialogTitle"
    :feedback="totpDialogFeedback"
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
        password-toggle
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
      <details v-if="totpSecret" class="group/totp-key">
        <summary
          class="inline-flex items-center gap-1.5 min-h-[30px] cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[13px]/[1.65] font-sans font-ui-medium text-metadata hover:text-ink transition-colors duration-160 ease-ink"
        >
          <Icon
            :icon="ChevronRight"
            :size="14"
            class="transition-transform duration-160 ease-ink group-open/totp-key:rotate-90"
          />
          <span>{{ t(locale, "securityTotpManualKeyToggle") }}</span>
        </summary>
        <div class="flex flex-wrap items-center gap-2 min-w-0 mt-2">
          <code class="min-w-0 break-all font-mono font-normal text-[14px]/[1.55] select-all">
            {{ totpSecret }}
          </code>
          <Button type="button" @click="handleCopyText(totpSecret, 'totp')">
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
          :aria-describedby="getFieldDescribedBy('totp-verify-code', { error: Boolean(totpError) })"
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

    <RecoveryCodesPanel
      v-else
      v-model:acknowledged="recoveryAck"
      :codes="recoveryCodes"
      @copy="handleCopyText(recoveryCodes.join('\n'), 'totp')"
      @done="totpSetupOpen = false"
    />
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
    :feedback="resetDialogFeedback"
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
        password-toggle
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

    <RecoveryCodesPanel
      v-else
      v-model:acknowledged="resetBackupAck"
      :codes="recoveryCodes"
      @copy="handleCopyText(recoveryCodes.join('\n'), 'reset')"
      @done="resetBackupOpen = false"
    />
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
        password-toggle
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
</template>
