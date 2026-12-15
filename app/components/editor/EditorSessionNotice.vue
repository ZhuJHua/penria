<script setup lang="ts">
import { AlertCircle, ExternalLink } from "lucide-vue-next";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n";
import { buildLoginRedirectHref } from "~/utils/admin-api";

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
  <div class="surface-inset form-stack" role="alert">
    <div class="feedback-note" data-tone="error">
      <AlertCircle :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
      <div>
        <strong>{{ t(locale, "sessionExpiredTitle") }}</strong>
        <p>{{ t(locale, "sessionExpiredDesc") }}</p>
      </div>
    </div>
    <div class="od-cluster">
      <a
        class="button primary"
        :href="loginHref"
        :target="props.newTab ? '_blank' : undefined"
        :rel="props.newTab ? 'noopener noreferrer' : undefined"
      >
        <ExternalLink
          v-if="props.newTab"
          :size="14"
          :stroke-width="1.65"
          class="od-icon"
          aria-hidden="true"
        />
        {{ t(locale, "signInAgain") }}
      </a>
    </div>
  </div>
</template>
