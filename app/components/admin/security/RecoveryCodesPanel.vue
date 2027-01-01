<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n/admin";
import { Button, Checkline, FeedbackNote, Icon } from "~/components/ui";
import { useSiteStore } from "~/stores/site";

const props = defineProps<{
  codes: readonly string[];
}>();

const acknowledged = defineModel<boolean>("acknowledged", { required: true });

const emit = defineEmits<{
  copy: [];
  done: [];
}>();

const { locale } = storeToRefs(useSiteStore());
</script>

<template>
  <div class="grid gap-4 content-start">
    <FeedbackNote tone="warning">{{ t(locale, "securityRecoveryDesc") }}</FeedbackNote>
    <div
      class="bg-inset border border-hairline rounded-control px-4 py-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-start"
    >
      <code
        v-for="code in props.codes"
        :key="code"
        class="font-mono font-normal text-[14px]/[1.55] select-all"
      >
        {{ code }}
      </code>
    </div>
    <Checkline v-model="acknowledged" :label="t(locale, 'securityRecoveryAckLabel')" />
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <Button @click="emit('copy')">
        <Icon :icon="Copy" :size="14" />
        <span>{{ t(locale, "securityCopyAllRecovery") }}</span>
      </Button>
      <Button variant="primary" :disabled="!acknowledged" @click="emit('done')">
        {{ t(locale, "done") }}
      </Button>
    </div>
  </div>
</template>
