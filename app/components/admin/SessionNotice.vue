<script setup lang="ts">
import { computed } from "vue";
import { t } from "#shared/i18n";
import { FeedbackNote, LinkButton } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { buildLoginRedirectHref } from "~/utils/admin-api";

const props = withDefaults(
  defineProps<{
    /** Open sign-in in a new tab to preserve unsaved in-memory editor state. */
    newTab?: boolean;
  }>(),
  {
    newTab: false,
  },
);

const { locale } = useAdminLocale();
const href = computed(() => buildLoginRedirectHref());
</script>

<template>
  <div class="surface-inset form-stack" role="alert">
    <FeedbackNote tone="warning">
      <strong>{{ t(locale, "sessionExpiredTitle") }}</strong>
      —
      {{ t(locale, "sessionExpiredDesc") }}
    </FeedbackNote>
    <div class="od-cluster">
      <LinkButton
        :href="href"
        variant="primary"
        :external="true"
        :target="props.newTab ? '_blank' : undefined"
        :rel="props.newTab ? 'noopener noreferrer' : undefined"
      >
        {{ t(locale, "signInAgain") }}
      </LinkButton>
    </div>
  </div>
</template>
