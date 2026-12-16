<script setup lang="ts">
import { AlertCircle, ExternalLink } from "lucide-vue-next";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n";
import { buildLoginRedirectHref } from "~/utils/admin-api";
import { EDITOR_UI } from "./editor-helpers";

const props = withDefaults(
  defineProps<{
    locale: Locale;
    newTab?: boolean;
  }>(),
  {
    newTab: false,
  },
);

const loginHref = computed(() => buildLoginRedirectHref());
</script>

<template>
  <div :class="[EDITOR_UI.surfaceInset, 'grid gap-4 content-start']" role="alert">
    <div :class="EDITOR_UI.feedbackError" data-tone="error">
      <AlertCircle :size="16" :stroke-width="1.65" class="shrink-0 mt-[0.2em]" aria-hidden="true" />
      <div class="min-w-0">
        <strong>{{ t(locale, "sessionExpiredTitle") }}</strong>
        <p>{{ t(locale, "sessionExpiredDesc") }}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <a
        :class="EDITOR_UI.buttonPrimary"
        :href="loginHref"
        :target="props.newTab ? '_blank' : undefined"
        :rel="props.newTab ? 'noopener noreferrer' : undefined"
      >
        <ExternalLink
          v-if="props.newTab"
          :size="14"
          :stroke-width="1.65"
          class="shrink-0"
          aria-hidden="true"
        />
        {{ t(locale, "signInAgain") }}
      </a>
    </div>
  </div>
</template>
