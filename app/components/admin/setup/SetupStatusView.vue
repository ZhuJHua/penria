<script setup lang="ts">
import { LoaderCircle } from "@lucide/vue";
import { FeedbackNote, Heading, Icon, Surface } from "@penria/ui";
import { type Locale, t } from "#shared/i18n/admin";
import LinkButton from "~/components/app/LinkButton.vue";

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
      <Heading :level="1" size="lg" id="setup-stage-title" tabindex="-1">
        {{ t(props.locale, "setupReadyHeading") }}
      </Heading>
    </div>
    <Surface>
      <FeedbackNote tone="info">{{ t(props.locale, "setupClosedError") }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <LinkButton href="/admin/login" variant="primary" :external="true">
          {{ t(props.locale, "setupClosedSignInCta") }}
        </LinkButton>
      </div>
    </Surface>
  </section>

  <section
    v-else-if="props.mode === 'ready'"
    class="grid gap-6 content-start min-w-0"
    aria-labelledby="setup-stage-title"
  >
    <div class="grid gap-1.5">
      <Heading :level="1" size="lg" id="setup-stage-title" tabindex="-1">
        {{ t(props.locale, "setupReadyHeading") }}
      </Heading>
      <p class="type-meta">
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
    <Heading :level="1" size="lg" id="setup-stage-title" tabindex="-1">
      {{ t(props.locale, props.reuse ? "setupStepReconnect" : "setupStepLaunch") }}
    </Heading>
    <Surface role="status" aria-live="polite" class="gap-2.5 p-5">
      <div class="flex items-center gap-2.5 font-sans font-ui-semibold text-interface/[1.4]">
        <Icon :icon="LoaderCircle" :size="18" class="animate-spin" />
        <span>{{ t(props.locale, "setupPendingTitle") }}</span>
      </div>
      <p class="type-meta">
        {{ t(props.locale, "setupPendingDesc") }}
      </p>
    </Surface>
  </section>
</template>
