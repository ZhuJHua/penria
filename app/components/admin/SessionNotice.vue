<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t } from "#shared/i18n/admin";
import { FeedbackNote, LinkButton } from "~/components/ui";
import { useSiteStore } from "~/stores/site";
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

const { locale } = storeToRefs(useSiteStore());
const href = computed(() => buildLoginRedirectHref());
</script>

<template>
  <div
    class="bg-inset border border-hairline rounded-control px-4 py-3.5 grid gap-4 content-start"
    role="alert"
  >
    <FeedbackNote tone="warning">
      <strong>{{ t(locale, "sessionExpiredTitle") }}</strong>
      —
      {{ t(locale, "sessionExpiredDesc") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2 min-w-0">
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
