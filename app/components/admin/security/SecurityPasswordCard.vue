<script setup lang="ts">
import { storeToRefs } from "pinia";
import { ref } from "vue";
import { t } from "#shared/i18n/admin";
import { Button, Checkline, Dialog, Field, getFieldDescribedBy } from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";

const props = defineProps<{
  email?: string | null;
}>();

const emit = defineEmits<{
  unauthorized: [];
  sessionsChanged: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const passwordOpen = ref(false);
const currentPassword = ref("");
const newPassword = ref("");
const confirmNewPassword = ref("");
const revokeOthersOnPassword = ref(true);
const passwordBusy = ref(false);
const passwordError = ref("");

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
    if (revokeOthersOnPassword.value) emit("sessionsChanged");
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
</script>

<template>
  <div class="py-3.5 border-b border-hairline">
    <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
      {{ t(locale, "securityPasswordTitle") }}
    </h3>
    <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
      <span
        class="min-w-0 [overflow-wrap:anywhere] text-[13px]/[1.65] font-sans text-metadata tabular-nums"
      >
        {{ props.email ?? "—" }}
      </span>
      <Button @click="openPasswordDialog">{{ t(locale, "securityChangePassword") }}</Button>
    </div>
  </div>

  <Dialog
    id="dialog-change-password"
    :open="passwordOpen"
    :dismissible="!passwordBusy"
    :title="t(locale, 'securityChangePassword')"
    :feedback="passwordError ? { tone: 'error', message: passwordError } : null"
    @close="!passwordBusy && (passwordOpen = false)"
  >
    <form class="grid gap-4 content-start" novalidate @submit.prevent="handleChangePassword">
      <Field
        :label="t(locale, 'securityCurrentPassword')"
        html-for="pw-current"
        password-toggle
        required
      >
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
        password-toggle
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
      <Field
        :label="t(locale, 'securityConfirmNewPassword')"
        html-for="pw-confirm"
        password-toggle
        required
      >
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
</template>
