<script setup lang="ts">
import { type Locale, t } from "#shared/i18n";

defineProps<{ locale: Locale }>();
defineEmits<{ retry: [] }>();
</script>

<template>
  <div class="mx-auto min-w-0 max-w-[var(--stream)] space-y-4" role="alert">
    <p>{{ t(locale, "loadFailed") }}</p>
    <button
      type="button"
      class="inline-flex min-h-11 items-center justify-center gap-[7px] rounded-[2px] border border-hairline bg-paper px-3 py-1.5 font-sans font-ui-medium text-[14px] leading-[1.55] tracking-[0.02em] text-ink transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:bg-inset active:scale-[0.985] md:min-h-9"
      @click="$emit('retry')"
    >
      {{ t(locale, "retry") }}
    </button>
  </div>
</template>
