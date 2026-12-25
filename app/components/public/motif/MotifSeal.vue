<script setup lang="ts">
import { type Locale, t, tf } from "#shared/i18n";
import type { MotifId } from "#shared/lib/motif";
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
const buttonRef = ref<HTMLButtonElement | null>(null);

const sealSvg = computed(() => MOTIF_SEAL_SVGS[props.motif]);
const motifName = computed(() => t(props.locale, `motif_${props.motif}`));

function handleActivate() {
  siteStore.motifGreetingDismissed = false;
  const rect = buttonRef.value?.getBoundingClientRect();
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
  <button
    v-else
    ref="buttonRef"
    type="button"
    class="motif-seal-trigger inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-metadata transition-colors duration-160 ease-ink hover:bg-inset hover:text-ink"
    :title="props.greeting || motifName"
    :aria-label="tf(props.locale, 'motifSealAria', { name: motifName })"
    @click="handleActivate"
  >
    <span
      class="motif-seal-art inline-flex items-center justify-center"
      aria-hidden="true"
      v-html="sealSvg"
    />
  </button>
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
