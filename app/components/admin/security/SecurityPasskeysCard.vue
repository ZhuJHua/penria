<script setup lang="ts">
import { KeyRound, RefreshCw, Trash2 } from "lucide-vue-next";
import { computed, nextTick, ref } from "vue";
import type { AdminPasskeyItem } from "#shared/contracts";
import { t } from "#shared/i18n";
import { Button, ConfirmDialog, Dialog, FeedbackNote, Field, Icon } from "~/components/ui";
import { useSiteState } from "~/composables/useSiteState";
import { useToast } from "~/composables/useToast";
import { authClient } from "~/utils/auth-client";
import { formatLocalDateTime, isPasskeyCancelledError } from "../format";
import type { OverviewState } from "./types";

const props = defineProps<{
  overviewState: OverviewState;
  reloadOverview: () => Promise<void>;
}>();

const { locale } = useSiteState();
const { toast } = useToast();

const addPasskeyOpen = ref(false);
const passkeyName = ref("");
const passkeyBusy = ref(false);
const passkeyNotice = ref<{ tone: "info" | "error"; message: string } | null>(null);
const removePasskeyTarget = ref<AdminPasskeyItem | null>(null);
const removingPasskey = ref(false);
const passkeyNameRef = ref<HTMLInputElement | null>(null);

const overview = computed(() => props.overviewState.data);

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
    await props.reloadOverview();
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
    await props.reloadOverview();
    toast(t(locale.value, "securityPasskeyRemoved"), "success");
  } catch (err) {
    toast(err instanceof Error ? err.message : t(locale.value, "errorGeneric"), "error");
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
</template>
