<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import {
  Button,
  ConfirmDialog,
  type DialogFeedback,
  FeedbackNote,
  Heading,
  Icon,
  Stamp,
} from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed, ref } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { formatLocalDateTime } from "~/utils/format";
import { summarizeUserAgent } from "../format";
import type { SessionsState } from "./types";

const props = defineProps<{
  state: SessionsState;
  reloadSessions: () => Promise<void>;
}>();

const emit = defineEmits<{
  unauthorized: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const confirmRevokeSessions = ref(false);
const revokingSessions = ref(false);
const revokeFeedback = ref<DialogFeedback | null>(null);

const otherSessionCount = computed(() => props.state.sessions.filter((s) => !s.current).length);

function openRevokeSessions() {
  revokeFeedback.value = null;
  confirmRevokeSessions.value = true;
}

function closeRevokeSessions() {
  if (revokingSessions.value) return;
  revokeFeedback.value = null;
  confirmRevokeSessions.value = false;
}

async function handleRevokeOtherSessions() {
  revokingSessions.value = true;
  revokeFeedback.value = null;
  try {
    await adminApi.revokeOtherSessions();
    confirmRevokeSessions.value = false;
    toast(t(locale.value, "saved"), "success");
    await props.reloadSessions();
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      confirmRevokeSessions.value = false;
      emit("unauthorized");
      return;
    }
    revokeFeedback.value = {
      tone: "error",
      message: err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"),
    };
  } finally {
    revokingSessions.value = false;
  }
}
</script>

<template>
  <div class="py-3.5 border-b border-hairline">
    <Heading :level="3" size="xs" class="mb-1.5">
      {{ t(locale, "securitySessionsTitle") }}
    </Heading>
    <p
      v-if="props.state.status === 'loading' && props.state.sessions.length === 0"
      class="type-meta"
    >
      {{ t(locale, "loading") }}
    </p>
    <FeedbackNote v-else-if="props.state.status === 'fresh_required'" tone="info">
      {{ t(locale, "securityFreshSessionRequired") }}
    </FeedbackNote>
    <div v-else-if="props.state.status === 'error'" class="grid gap-4 content-start">
      <FeedbackNote tone="error">{{ props.state.message }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button @click="props.reloadSessions()">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>
    </div>
    <div v-else class="divide-y divide-hairline">
      <div
        v-for="item in props.state.sessions"
        :key="item.id"
        class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2"
      >
        <div class="min-w-0 [overflow-wrap:anywhere]">
          <div>{{ summarizeUserAgent(item.userAgent, locale) }}</div>
          <div class="type-meta">
            {{ formatLocalDateTime(item.createdAt, locale) }}
          </div>
        </div>
        <Stamp v-if="item.current" tone="success">
          {{ t(locale, "securityCurrentDevice") }}
        </Stamp>
        <span v-else class="type-meta">
          {{ t(locale, "securityOtherDevice") }}
        </span>
      </div>
      <div class="flex justify-between flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
        <span class="type-meta">
          {{ otherSessionCount === 0 ? t(locale, "securityNoOtherSessions") : "" }}
        </span>
        <Button v-if="otherSessionCount > 0" tone="error" @click="openRevokeSessions">
          {{ t(locale, "securitySignOutOthers") }}
        </Button>
      </div>
    </div>
  </div>

  <ConfirmDialog
    :open="confirmRevokeSessions"
    :title="t(locale, 'securitySignOutOthers')"
    :message="t(locale, 'securitySignOutOthersConfirm')"
    :feedback="revokeFeedback"
    :confirm-label="t(locale, 'securitySignOutOthers')"
    destructive
    :busy="revokingSessions"
    @close="closeRevokeSessions"
    @confirm="handleRevokeOtherSessions"
  />
</template>
