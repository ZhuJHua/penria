<script setup lang="ts">
import { LoaderCircle } from "@lucide/vue";
import { type Locale, t } from "#shared/i18n/admin";
import { FeedbackNote, Icon, LinkButton } from "~/components/ui";

const props = defineProps<{
  locale: Locale;
  mode: "closed" | "ready" | "launching";
  reuse: boolean;
  adminHref: string;
}>();
</script>

<template>
  <section
    v-if="props.mode === 'closed'"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(props.locale, "setupReadyHeading") }}
      </h1>
    </div>
    <div
      class="bg-inset border border-hairline rounded-control px-4 py-3.5 grid gap-4 content-start"
    >
      <FeedbackNote tone="info">{{ t(props.locale, "setupClosedError") }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <LinkButton href="/admin/login" variant="primary" :external="true">
          {{ t(props.locale, "setupClosedSignInCta") }}
        </LinkButton>
      </div>
    </div>
  </section>

  <section
    v-else-if="props.mode === 'ready'"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(props.locale, "setupReadyHeading") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(props.locale, props.reuse ? "setupReadyReuseDesc" : "setupReadyNewDesc") }}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <LinkButton :href="props.adminHref" variant="primary" :external="true">
        {{ t(props.locale, "setupBtnOpenAdmin") }}
      </LinkButton>
      <LinkButton href="/" :external="true">{{ t(props.locale, "setupBtnVisitHome") }}</LinkButton>
    </div>
  </section>

  <section v-else class="grid gap-6 content-start min-w-0" aria-labelledby="setup-stage-title">
    <h1
      id="setup-stage-title"
      class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
      tabindex="-1"
    >
      {{ t(props.locale, props.reuse ? "setupStepReconnect" : "setupStepLaunch") }}
    </h1>
    <div
      class="grid gap-2.5 p-5 bg-inset border border-hairline rounded-control"
      role="status"
      aria-live="polite"
    >
      <div class="flex items-center gap-2.5 font-sans font-ui-semibold text-[15px]/[1.4]">
        <Icon :icon="LoaderCircle" :size="18" class="animate-spin" />
        <span>{{ t(props.locale, "setupPendingTitle") }}</span>
      </div>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(props.locale, "setupPendingDesc") }}
      </p>
    </div>
  </section>
</template>
