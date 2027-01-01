<script setup lang="ts">
import { KeyRound, RefreshCw, Trash2 } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, ref } from "vue";
import type { AdminPasskeyItem } from "#shared/contracts";
import { t } from "#shared/i18n/admin";
import {
  Button,
  ConfirmDialog,
  type ControlHandle,
  Dialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  Icon,
  Input,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { authClient } from "~/utils/auth-client";
import { formatLocalDateTime, isPasskeyCancelledError } from "../format";
import type { OverviewState } from "./types";

const props = defineProps<{
  overviewState: OverviewState;
  reloadOverview: () => Promise<void>;
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const addPasskeyOpen = ref(false);
const passkeyName = ref("");
const passkeyBusy = ref(false);
const passkeyNotice = ref<DialogFeedback | null>(null);
const removePasskeyTarget = ref<AdminPasskeyItem | null>(null);
const removeFeedback = ref<DialogFeedback | null>(null);
const removingPasskey = ref(false);
const passkeyNameRef = ref<ControlHandle<HTMLInputElement> | null>(null);

const overview = computed(() => props.overviewState.data);

function openAddPasskey() {
  passkeyName.value = t(locale.value, "securityPasskeyDefaultName");
  passkeyNotice.value = null;
  addPasskeyOpen.value = true;
}

async function handleAddPasskey() {
  passkeyNotice.value = null;
  passkeyBusy.value = true;
  let refocusName = false;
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
        refocusName = true;
      } else {
        passkeyNotice.value = {
          tone: "error",
          message: result.error.message || t(locale.value, "authPasskeyFailed"),
        };
      }
    } else {
      addPasskeyOpen.value = false;
      await props.reloadOverview();
      toast(t(locale.value, "securityPasskeyAdded"), "success");
    }
  } catch (err) {
    if (isPasskeyCancelledError(err)) {
      passkeyNotice.value = { tone: "info", message: t(locale.value, "securityPasskeyCancelled") };
      refocusName = true;
    } else {
      passkeyNotice.value = {
        tone: "error",
        message: err instanceof Error ? err.message : t(locale.value, "authPasskeyFailed"),
      };
    }
  } finally {
    passkeyBusy.value = false;
  }
  if (refocusName) {
    await nextTick();
    passkeyNameRef.value?.focus();
  }
}

function openRemovePasskey(pk: AdminPasskeyItem) {
  removeFeedback.value = null;
  removePasskeyTarget.value = pk;
}

function closeRemovePasskey() {
  if (removingPasskey.value) return;
  removeFeedback.value = null;
  removePasskeyTarget.value = null;
}

async function handleRemovePasskey() {
  if (!removePasskeyTarget.value) return;
  removingPasskey.value = true;
  removeFeedback.value = null;
  try {
    const result = await authClient.passkey.deletePasskey({ id: removePasskeyTarget.value.id });
    if (result?.error) {
      removeFeedback.value = {
        tone: "error",
        message: result.error.message || t(locale.value, "errorGeneric"),
      };
      return;
    }
    removePasskeyTarget.value = null;
    await props.reloadOverview();
    toast(t(locale.value, "securityPasskeyRemoved"), "success");
  } catch (err) {
    removeFeedback.value = {
      tone: "error",
      message: err instanceof Error ? err.message : t(locale.value, "errorGeneric"),
    };
  } finally {
    removingPasskey.value = false;
  }
}
</script>

<template>
  <div class="py-3.5 border-b border-hairline">
    <h3 class="font-sans font-ui-semibold text-[17px]/[1.4] mb-1.5 text-ink">
      {{ t(locale, "securityPasskeysTitle") }}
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
      <FeedbackNote tone="error">{{ t(locale, "securityPasskeyLoadFailed") }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button @click="props.reloadOverview()">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>
    </div>
    <template v-else>
      <div v-if="props.overviewState.status === 'error'" class="mb-2 grid gap-3 content-start">
        <FeedbackNote tone="error">
          {{ props.overviewState.message || t(locale, "securityPasskeyLoadFailed") }}
        </FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="props.reloadOverview()">
            <Icon :icon="RefreshCw" :size="14" />
            <span>{{ t(locale, "retry") }}</span>
          </Button>
        </div>
      </div>
      <div class="divide-y divide-hairline">
        <template v-if="overview && overview.passkeys.length > 0">
          <div
            v-for="pk in overview.passkeys"
            :key="pk.id"
            class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
          >
            <div class="min-w-0 [overflow-wrap:anywhere]">
              <div>{{ pk.name || t(locale, "securityPasskeyDefaultName") }}</div>
              <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ pk.deviceType }}{{
                  pk.backedUp ? ` · ${t(locale, "adminPasskeySynced")}` : ""
                }}{{ pk.createdAt ? ` · ${formatLocalDateTime(pk.createdAt, locale)}` : "" }}
              </div>
            </div>
            <Button tone="error" @click="openRemovePasskey(pk)">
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
    </template>
  </div>

  <Dialog
    id="dialog-add-passkey"
    :open="addPasskeyOpen"
    :dismissible="!passkeyBusy"
    initial-focus-selector="#passkey-name"
    :title="t(locale, 'securityAddPasskey')"
    :feedback="passkeyNotice"
    @close="!passkeyBusy && (addPasskeyOpen = false)"
  >
    <form class="grid gap-4 content-start" novalidate @submit.prevent="handleAddPasskey">
      <Field :label="t(locale, 'securityPasskeyDeviceName')" html-for="passkey-name">
        <Input
          id="passkey-name"
          ref="passkeyNameRef"
          v-model="passkeyName"
          type="text"
          maxlength="64"
          :disabled="passkeyBusy"
          @input="passkeyNotice && (passkeyNotice = null)"
        />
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
    :feedback="removeFeedback"
    :confirm-label="t(locale, 'remove')"
    destructive
    :busy="removingPasskey"
    @close="closeRemovePasskey"
    @confirm="handleRemovePasskey"
  />
</template>
