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
  <section
    class="mx-auto my-[clamp(2rem,9vh,6rem)] grid w-[min(100%,24rem)] content-start gap-4 rounded-[4px] border border-hairline p-[clamp(20px,4vw,32px)] [overflow-wrap:anywhere]"
  >
    <p
      class="flex flex-wrap items-center gap-2 font-sans font-ui-regular text-[13px] leading-[1.65] text-metadata tabular-nums"
    >
      <Lock :size="16" :stroke-width="1.65" class="size-4 shrink-0" aria-hidden="true" />
      {{ t(locale, "protectedPost") }}
    </p>
    <h1
      class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]"
    >
      {{ title }}
    </h1>
    <form class="grid content-start gap-4" method="post" @submit.prevent="handleSubmit">
      <label for="post-password" class="font-sans text-[14px] leading-normal text-secondary">
        {{ t(locale, "authPassword") }}
      </label>
      <input
        id="post-password"
        v-model="password"
        class="min-h-[42px] w-full min-w-0 max-w-full rounded-[2px] border border-hairline bg-paper px-2.5 py-2 text-ink transition-[background-color,border-color,color] duration-180 ease-out focus:border-secondary"
        type="password"
        name="password"
        required
        maxlength="128"
        autocomplete="current-password"
      >
      <button
        class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink no-underline transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:enabled:bg-inset active:enabled:scale-[0.985] disabled:border-hairline disabled:bg-inset disabled:text-metadata md:min-h-9"
        type="submit"
        :disabled="busy"
      >
        {{ t(locale, "unlock") }}
      </button>
      <p
        role="alert"
        class="font-sans font-ui-regular text-[13px] leading-[1.65] text-feedback-text tabular-nums"
        data-tone="error"
      >
        {{ errorMessage }}
      </p>
    </form>
  </section>
</template>
