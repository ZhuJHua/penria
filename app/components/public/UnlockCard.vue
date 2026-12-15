<script setup lang="ts">
import { Lock } from "lucide-vue-next";
import { type Locale, t } from "#shared/i18n";
import { unlockMessage } from "#shared/lib/unlock-message";

const props = defineProps<{
  id: string;
  title: string;
  locale: Locale;
}>();

const emit = defineEmits<{
  unlocked: [];
}>();

const password = ref("");
const busy = ref(false);
const errorMessage = ref("");

async function handleSubmit() {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = "";
  const messages = {
    error: t(props.locale, "unlockFailed"),
    busy: t(props.locale, "unlockBusy"),
    wait: t(props.locale, "unlockWait"),
  };
  try {
    const res = await fetch(`/api/posts/${encodeURIComponent(props.id)}/unlock`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: password.value }),
    });
    if (res.ok) {
      emit("unlocked");
      return;
    }
    errorMessage.value = unlockMessage(res, messages);
  } catch {
    errorMessage.value = messages.error;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="unlock-card form-stack">
    <p class="meta od-cluster">
      <Lock :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
      {{ t(locale, "protectedPost") }}
    </p>
    <h1 class="page-title">{{ title }}</h1>
    <form class="form-stack" method="post" @submit.prevent="handleSubmit">
      <label for="post-password">{{ t(locale, "authPassword") }}</label>
      <input
        id="post-password"
        v-model="password"
        class="input"
        type="password"
        name="password"
        required
        maxlength="128"
        autocomplete="current-password"
      >
      <button class="button" type="submit" :disabled="busy">
        {{ t(locale, "unlock") }}
      </button>
      <p role="alert" class="meta" data-tone="error">{{ errorMessage }}</p>
    </form>
  </section>
</template>
