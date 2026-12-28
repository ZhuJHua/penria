<script setup lang="ts">
import { storeToRefs } from "pinia";
import { onMounted, ref } from "vue";
import { t } from "#shared/i18n/admin";
import { useSiteStore } from "~/stores/site";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { authClient } from "~/utils/auth-client";
import SecurityPasskeysCard from "./security/SecurityPasskeysCard.vue";
import SecurityPasswordCard from "./security/SecurityPasswordCard.vue";
import SecuritySessionsCard from "./security/SecuritySessionsCard.vue";
import SecurityTwoFactorCard from "./security/SecurityTwoFactorCard.vue";
import type { OverviewState, SessionsState } from "./security/types";

const emit = defineEmits<{
  unauthorized: [];
}>();

const sessionState = authClient.useSession();
const { locale } = storeToRefs(useSiteStore());

const sessionsState = ref<SessionsState>({ status: "loading", sessions: [] });
const overviewState = ref<OverviewState>({ status: "loading", data: null });

async function loadSessions() {
  sessionsState.value = { status: "loading", sessions: sessionsState.value.sessions };
  try {
    const res = await adminApi.listSessions();
    sessionsState.value = { status: "ready", sessions: res.sessions };
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      sessionsState.value = {
        status: "error",
        sessions: sessionsState.value.sessions,
        message: t(locale.value, "sessionExpiredDesc"),
      };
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
      overviewState.value = {
        status: "error",
        data: overviewState.value.data,
        message: t(locale.value, "sessionExpiredDesc"),
      };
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

onMounted(() => {
  void Promise.allSettled([loadSessions(), loadOverview()]);
});
</script>

<template>
  <section
    id="account-security"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-180 ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-security-heading"
  >
    <h2
      id="settings-security-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupSecurity") }}
    </h2>

    <SecurityPasswordCard
      :email="sessionState.data?.user.email"
      @unauthorized="emit('unauthorized')"
      @sessions-changed="void loadSessions()"
    />

    <SecuritySessionsCard
      :state="sessionsState"
      :reload-sessions="loadSessions"
      @unauthorized="emit('unauthorized')"
    />

    <SecurityTwoFactorCard :overview-state="overviewState" :reload-overview="loadOverview" />

    <SecurityPasskeysCard :overview-state="overviewState" :reload-overview="loadOverview" />
  </section>
</template>
