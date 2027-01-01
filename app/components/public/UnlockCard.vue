<script setup lang="ts">
import { Lock } from "@lucide/vue";
import { Button, type ControlHandle, FeedbackNote, Heading, PasswordInput } from "@penria/ui";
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

const inputId = useId();
const errorId = useId();
const password = ref("");
const passwordInputRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const busy = ref(false);
const errorMessage = ref("");

async function handleSubmit() {
  if (busy.value) return;
  if (!password.value) {
    errorMessage.value = t(props.locale, "unlockFailed");
    passwordInputRef.value?.focus();
    return;
  }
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
  <section
    class="mx-auto my-[clamp(2rem,9vh,6rem)] grid w-[min(100%,24rem)] content-start gap-4 rounded-card border border-hairline p-[clamp(20px,4vw,32px)] [overflow-wrap:anywhere]"
  >
    <p class="flex flex-wrap items-center gap-2 type-meta">
      <Lock :size="16" class="size-4 shrink-0" aria-hidden="true" />
      {{ t(locale, "protectedPost") }}
    </p>
    <Heading :level="1" class="w-fit">
      {{ title }}
    </Heading>
    <form class="grid content-start gap-4" method="post" novalidate @submit.prevent="handleSubmit">
      <label :for="inputId" class="font-sans text-control leading-normal text-secondary">
        {{ t(locale, "authPassword") }}
      </label>
      <PasswordInput
        :id="inputId"
        ref="passwordInputRef"
        v-model="password"
        name="password"
        required
        maxlength="128"
        autocomplete="current-password"
        :invalid="Boolean(errorMessage)"
        :aria-describedby="errorMessage ? errorId : undefined"
        @input="if (errorMessage) errorMessage = '';"
      />
      <Button type="submit" :disabled="busy">
        {{ t(locale, "unlock") }}
      </Button>
      <FeedbackNote v-if="errorMessage" :id="errorId" tone="error" role="alert">
        {{ errorMessage }}
      </FeedbackNote>
    </form>
  </section>
</template>
