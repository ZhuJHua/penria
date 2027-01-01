<script setup lang="ts">
import { type Locale, t, tf } from "#shared/i18n";
import type { MotifId } from "#shared/lib/motif";
import Button from "~/components/ui/Button.vue";
import Tooltip from "~/components/ui/Tooltip.vue";
import { useSiteStore } from "~/stores/site";
import { emitMotifBurst } from "./burst";
import { MOTIF_SEAL_SVGS } from "./icons";

const props = withDefaults(
  defineProps<{
    motif: MotifId;
    locale: Locale;
    greeting?: string;
    decorative?: boolean;
  }>(),
  {
    greeting: "",
    decorative: false,
  },
);

const siteStore = useSiteStore();

const sealSvg = computed(() => MOTIF_SEAL_SVGS[props.motif]);
const motifName = computed(() => t(props.locale, `motif_${props.motif}`));

function handleActivate(event: MouseEvent) {
  siteStore.motifGreetingDismissed = false;
  const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  const rect = target?.getBoundingClientRect();
  if (rect) {
    emitMotifBurst({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
  }
}
</script>

<template>
  <span
    v-if="props.decorative"
    class="inline-flex size-6 shrink-0 items-center justify-center"
    aria-hidden="true"
    v-html="sealSvg"
  />
  <Tooltip v-else :content="props.greeting || motifName">
    <Button
      variant="icon"
      class="motif-seal-trigger size-7 min-w-7 min-h-7 md:w-7 md:min-h-7 shrink-0 text-metadata [&>svg]:size-auto"
      :aria-label="tf(props.locale, 'motifSealAria', { name: motifName })"
      @click="handleActivate"
    >
      <span
        class="motif-seal-art inline-flex items-center justify-center"
        aria-hidden="true"
        v-html="sealSvg"
      />
    </Button>
  </Tooltip>
</template>

<style scoped>
@keyframes motif-sprig-sway {
  0%,
  100% {
    transform: rotate(0deg) scale(1);
  }
  50% {
    transform: rotate(5deg) scale(1.06);
  }
}

.motif-seal-trigger:hover .motif-seal-art {
  animation: motif-sprig-sway 1.6s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .motif-seal-trigger:hover .motif-seal-art {
    animation: none;
  }
}
</style>
