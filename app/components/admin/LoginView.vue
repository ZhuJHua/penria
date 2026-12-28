<script setup lang="ts">
import { ArrowLeft, KeyRound } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, ref, watch } from "vue";
import { t, tf } from "#shared/i18n/admin";
import { isNetworkError, isPasskeyCancelledError } from "~/components/admin/format";
import {
  Button,
  FeedbackNote,
  Field,
  FieldError,
  getFieldDescribedBy,
  Icon,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { isSafeAdminRedirect } from "~/utils/admin-api";
import { authClient } from "~/utils/auth-client";

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const email = ref("");
const password = ref("");
const twoFactorStep = ref(false);
const useRecovery = ref(false);
const proofCode = ref("");
const busy = ref(false);
const passkeyBusy = ref(false);

const passwordError = ref<string | null>(null);
const passkeyFeedback = ref<{ tone: "info" | "error"; message: string } | null>(null);
const totpError = ref<string | null>(null);

const emailInputRef = ref<HTMLInputElement | null>(null);
const passwordInputRef = ref<HTMLInputElement | null>(null);
const proofInputRef = ref<HTMLInputElement | null>(null);
const pendingFocus = ref<"password" | "proof" | null>(null);

watch([twoFactorStep, useRecovery, busy], async ([isTwoFactor, , isBusy]) => {
  if (isTwoFactor && !isBusy) {
    await nextTick();
    proofInputRef.value?.focus();
  }
});

watch(twoFactorStep, async (isTwoFactor) => {
  if (!isTwoFactor && pendingFocus.value === "password") {
    pendingFocus.value = null;
    await nextTick();
    passwordInputRef.value?.focus();
  }
});

watch(busy, async (isBusy) => {
  if (!isBusy && pendingFocus.value === "proof") {
    pendingFocus.value = null;
    await nextTick();
    proofInputRef.value?.focus();
  }
});

function completeSignIn() {
  const redirectTarget = new URLSearchParams(window.location.search).get("redirect");
  const target = isSafeAdminRedirect(redirectTarget) ?? "/admin";
  window.location.replace(target.includes("#") ? target : target + window.location.hash);
}

async function handlePasswordSubmit() {
  if (busy.value || passkeyBusy.value) return;
  const trimmedEmail = email.value.trim();
  if (!trimmedEmail || !password.value) {
    passwordError.value = t(locale.value, "authInvalidCredentials");
    if (!trimmedEmail) emailInputRef.value?.focus();
    else passwordInputRef.value?.focus();
    return;
  }

  busy.value = true;
  passwordError.value = null;
  passkeyFeedback.value = null;
  try {
    const result = await authClient.signIn.email({
      email: trimmedEmail,
      password: password.value,
    });
    if (result.error) {
      if (result.error.status === 429) {
        passwordError.value = t(locale.value, "authRateLimited");
      } else if (isNetworkError(result.error)) {
        passwordError.value = t(locale.value, "authNetworkError");
      } else {
        passwordError.value = t(locale.value, "authInvalidCredentials");
      }
      return;
    }
    const data = result.data as { twoFactorRedirect?: boolean } | null | undefined;
    if (data?.twoFactorRedirect) {
      twoFactorStep.value = true;
      useRecovery.value = false;
      proofCode.value = "";
      password.value = "";
      totpError.value = null;
      return;
    }
    completeSignIn();
  } catch (error) {
    passwordError.value = isNetworkError(error)
      ? t(locale.value, "authNetworkError")
      : t(locale.value, "authInvalidCredentials");
  } finally {
    busy.value = false;
  }
}

async function handlePasskeySignIn() {
  if (busy.value || passkeyBusy.value) return;
  passkeyBusy.value = true;
  passkeyFeedback.value = null;
  passwordError.value = null;
  try {
    const result = await authClient.signIn.passkey();
    if (result?.error) {
      if (result.error.status === 429) {
        passkeyFeedback.value = { tone: "error", message: t(locale.value, "authRateLimited") };
      } else if (isPasskeyCancelledError(result.error)) {
        passkeyFeedback.value = { tone: "info", message: t(locale.value, "authPasskeyCancelled") };
      } else if (isNetworkError(result.error)) {
        passkeyFeedback.value = { tone: "error", message: t(locale.value, "authNetworkError") };
      } else {
        passkeyFeedback.value = { tone: "error", message: t(locale.value, "authPasskeyFailed") };
      }
      return;
    }
    completeSignIn();
  } catch (error) {
    if (isPasskeyCancelledError(error)) {
      passkeyFeedback.value = { tone: "info", message: t(locale.value, "authPasskeyCancelled") };
    } else if (isNetworkError(error)) {
      passkeyFeedback.value = { tone: "error", message: t(locale.value, "authNetworkError") };
    } else {
      passkeyFeedback.value = { tone: "error", message: t(locale.value, "authPasskeyFailed") };
    }
  } finally {
    passkeyBusy.value = false;
  }
}

async function handleTwoFactorSubmit() {
  if (busy.value) return;
  const clean = proofCode.value.trim();
  if (!clean) {
    totpError.value = t(
      locale.value,
      useRecovery.value ? "authInvalidRecovery" : "authInvalidTotp",
    );
    proofInputRef.value?.focus();
    return;
  }

  busy.value = true;
  totpError.value = null;
  try {
    const result = useRecovery.value
      ? await authClient.twoFactor.verifyBackupCode({ code: clean })
      : await authClient.twoFactor.verifyTotp({ code: clean });
    if (result.error) {
      if (result.error.status === 429) {
        totpError.value = t(locale.value, "authRateLimited");
      } else if (isNetworkError(result.error)) {
        totpError.value = t(locale.value, "authNetworkError");
      } else {
        totpError.value = t(
          locale.value,
          useRecovery.value ? "authInvalidRecovery" : "authInvalidTotp",
        );
      }
      pendingFocus.value = "proof";
      return;
    }
    toast(t(locale.value, "authSignIn"), "success");
    completeSignIn();
  } catch (error) {
    totpError.value = isNetworkError(error)
      ? t(locale.value, "authNetworkError")
      : t(locale.value, useRecovery.value ? "authInvalidRecovery" : "authInvalidTotp");
    pendingFocus.value = "proof";
  } finally {
    busy.value = false;
  }
}

const trimmedEmail = computed(() => email.value.trim());
const passwordErrorId = computed(() => (passwordError.value ? "login-password-error" : undefined));
</script>

<template>
  <div class="mb-5">
    <h1
      class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
    >
      {{ t(locale, twoFactorStep ? "authTwoFactorTitle" : "authSignIn") }}
    </h1>
  </div>

  <template v-if="twoFactorStep">
    <p class="mb-4 text-[13px]/[1.65] font-sans text-metadata tabular-nums">
      {{ tf(locale, "authTwoFactorForEmail", { email: trimmedEmail }) }}
    </p>
    <form
      class="grid gap-4 content-start py-4 border-t border-hairline"
      novalidate
      @submit.prevent="handleTwoFactorSubmit"
    >
      <Field
        :label="t(locale, useRecovery ? 'authRecoveryCode' : 'authTotpCode')"
        html-for="login-proof"
        :hint="t(locale, useRecovery ? 'authRecoveryHint' : 'authTotpHint')"
        :error="totpError"
      >
        <input
          ref="proofInputRef"
          id="login-proof"
          v-model="proofCode"
          type="text"
          :inputmode="useRecovery ? 'text' : 'numeric'"
          autocomplete="one-time-code"
          :autocapitalize="useRecovery ? 'characters' : 'none'"
          :maxlength="useRecovery ? 24 : 6"
          required
          :disabled="busy"
          :aria-invalid="totpError ? 'true' : undefined"
          :aria-describedby="
            getFieldDescribedBy('login-proof', { hint: true, error: Boolean(totpError) })
          "
          @input="totpError && (totpError = null)"
        >
      </Field>

      <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <Button type="submit" variant="primary" :disabled="busy">
          {{ busy ? t(locale, "authVerifying") : t(locale, "authVerifySubmit") }}
        </Button>
        <Button
          variant="quiet"
          :disabled="busy"
          @click="
            useRecovery = !useRecovery;
            proofCode = '';
            totpError = null;
          "
        >
          {{ t(locale, useRecovery ? "authUseTotpCode" : "authUseRecoveryCode") }}
        </Button>
      </div>

      <div>
        <Button
          variant="quiet"
          :disabled="busy"
          @click="
            pendingFocus = 'password';
            twoFactorStep = false;
            useRecovery = false;
            proofCode = '';
            totpError = null;
          "
        >
          <Icon :icon="ArrowLeft" :size="15" />
          {{ t(locale, "authBackToSignIn") }}
        </Button>
      </div>
    </form>
  </template>

  <form
    v-else
    class="grid gap-4 content-start py-4 border-t border-hairline"
    method="post"
    novalidate
    @submit.prevent="handlePasswordSubmit"
  >
    <Field :label="t(locale, 'authEmail')" html-for="login-email">
      <input
        ref="emailInputRef"
        id="login-email"
        v-model="email"
        name="email"
        type="email"
        autocomplete="username"
        required
        :disabled="busy || passkeyBusy"
        :aria-invalid="passwordError ? 'true' : undefined"
        :aria-describedby="passwordErrorId"
        @input="passwordError && (passwordError = null)"
      >
    </Field>

    <Field :label="t(locale, 'authPassword')" html-for="login-password" password-toggle>
      <input
        ref="passwordInputRef"
        id="login-password"
        v-model="password"
        name="password"
        type="password"
        autocomplete="current-password"
        maxlength="128"
        required
        :disabled="busy || passkeyBusy"
        :aria-invalid="passwordError ? 'true' : undefined"
        :aria-describedby="passwordErrorId"
        @input="passwordError && (passwordError = null)"
      >
    </Field>

    <FieldError :id="passwordErrorId" :message="passwordError" />

    <FeedbackNote v-if="passkeyFeedback" :tone="passkeyFeedback.tone">
      {{ passkeyFeedback.message }}
    </FeedbackNote>

    <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <Button type="submit" variant="primary" :disabled="busy || passkeyBusy">
        {{ busy ? t(locale, "authSigningIn") : t(locale, "authSignInSubmit") }}
      </Button>
      <Button :disabled="busy || passkeyBusy" @click="handlePasskeySignIn">
        <Icon :icon="KeyRound" :size="15" />
        {{ passkeyBusy ? t(locale, "authPasskeyPending") : t(locale, "authUsePasskey") }}
      </Button>
    </div>
  </form>
</template>
