<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { detectTextLang, type Locale, t } from "#shared/i18n";
import type { PublicSiteSummary } from "#shared/lib/site";

const props = defineProps<{
  site: Pick<
    PublicSiteSummary,
    "captionMode" | "captionLines" | "captionCategory" | "captionFallback"
  >;
  locale: Locale;
}>();

const lines = computed(() =>
  props.site.captionLines
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
);

const isHitokoto = computed(() => props.site.captionMode === "hitokoto");
const isRandom = computed(() => props.site.captionMode === "random" && lines.value.length > 1);
const randomSeed = useState<number>("penria-caption-seed", () => Math.random());
const initialQuote = computed(() => {
  if (isHitokoto.value) {
    return props.site.captionFallback.trim() || lines.value[0] || "";
  }
  if (isRandom.value) {
    const idx = Math.floor(randomSeed.value * lines.value.length) % lines.value.length;
    return lines.value[idx] ?? lines.value[0] ?? "";
  }
  return lines.value[0] || props.site.captionFallback.trim();
});

const quote = ref(initialQuote.value);
const source = ref("");
const loading = ref(false);

watch(initialQuote, (next) => {
  quote.value = next;
  source.value = "";
});

async function refresh() {
  if (isRandom.value) {
    const options = lines.value.filter((text) => text !== quote.value);
    quote.value = options[Math.floor(Math.random() * options.length)] ?? lines.value[0] ?? "";
    source.value = "";
    return;
  }
  if (!isHitokoto.value) return;
  loading.value = true;
  try {
    const url = new URL("https://v1.hitokoto.cn/");
    if (props.site.captionCategory) url.searchParams.set("c", props.site.captionCategory);
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return;
    const data = (await res.json()) as {
      hitokoto?: string;
      from_who?: string | null;
      from?: string | null;
    };
    if (!data.hitokoto?.trim()) return;
    quote.value = data.hitokoto;
    source.value = [data.from_who, data.from].filter(Boolean).join(" · ");
  } catch {
    // Keep the last quote or server-rendered fallback when offline.
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (isHitokoto.value) void refresh();
});
</script>

<template>
  <div v-if="quote || isHitokoto" class="epigraph" :hidden="!quote">
    <blockquote :lang="quote ? detectTextLang(quote, locale) : undefined">
      <span class="quote-line">{{ quote }}</span>
      <span class="epigraph-source">{{ source }}</span>
    </blockquote>
    <button
      v-if="isRandom || isHitokoto"
      type="button"
      class="quiet icon-button"
      :disabled="loading"
      :aria-label="t(locale, 'epigraphRefresh')"
      @click="refresh"
    >
      <RefreshCw :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
    </button>
  </div>
</template>
