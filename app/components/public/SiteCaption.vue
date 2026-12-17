<script lang="ts">
let hitokotoInFlight: Promise<void> | null = null;
</script>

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
const randomIndex = useState<number>("penria-caption-index", () =>
  Math.floor(Math.random() * Math.max(1, lines.value.length)),
);
const hitokotoState = useState<{
  quote: string;
  source: string;
  category: string;
  fetched: boolean;
}>("penria-hitokoto-quote", () => ({
  quote: "",
  source: "",
  category: "",
  fetched: false,
}));
const loading = useState<boolean>("penria-hitokoto-loading", () => false);

const fallbackQuote = computed(() => {
  if (isHitokoto.value) {
    return props.site.captionFallback.trim() || lines.value[0] || "";
  }
  if (isRandom.value) {
    const idx = randomIndex.value % lines.value.length;
    return lines.value[idx] ?? lines.value[0] ?? "";
  }
  return lines.value[0] || props.site.captionFallback.trim();
});

const hasMatchingHitokoto = computed(
  () =>
    isHitokoto.value &&
    Boolean(hitokotoState.value.quote) &&
    hitokotoState.value.category === props.site.captionCategory,
);

const quote = computed(() =>
  hasMatchingHitokoto.value ? hitokotoState.value.quote : fallbackQuote.value,
);
const source = computed(() => (hasMatchingHitokoto.value ? hitokotoState.value.source : ""));
const quoteLang = computed(() =>
  quote.value ? detectTextLang(quote.value, props.locale) : undefined,
);

async function fetchHitokoto(force = false) {
  if (!isHitokoto.value) return;
  if (!force && hitokotoInFlight) return hitokotoInFlight;
  const category = props.site.captionCategory;
  loading.value = true;
  const run = (async () => {
    try {
      const url = new URL("https://v1.hitokoto.cn/");
      if (category) url.searchParams.set("c", category);
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return;
      const data = (await res.json()) as {
        hitokoto?: string;
        from_who?: string | null;
        from?: string | null;
      };
      if (!data.hitokoto?.trim()) return;
      hitokotoState.value = {
        quote: data.hitokoto,
        source: [data.from_who, data.from].filter(Boolean).join(" · "),
        category,
        fetched: true,
      };
    } catch {
      // Keep the last quote or server-rendered fallback when offline.
    }
  })();
  hitokotoInFlight = run;
  try {
    await run;
  } finally {
    loading.value = false;
    if (hitokotoInFlight === run) hitokotoInFlight = null;
  }
}

function refresh() {
  if (isRandom.value) {
    const currentIdx = randomIndex.value % lines.value.length;
    const candidates = lines.value.map((_, idx) => idx).filter((idx) => idx !== currentIdx);
    randomIndex.value = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
    return;
  }
  if (isHitokoto.value && !loading.value) {
    void fetchHitokoto(true);
  }
}

onMounted(() => {
  if (
    isHitokoto.value &&
    (!hitokotoState.value.fetched || hitokotoState.value.category !== props.site.captionCategory)
  ) {
    void fetchHitokoto();
  }
});
</script>

<template>
  <div
    v-if="quote || isHitokoto"
    class="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-l border-hairline pl-3.5 [overflow-wrap:anywhere] md:mb-8 md:pl-[17px] lg:mb-0 lg:border-0 lg:pl-0"
    :hidden="!quote"
  >
    <blockquote
      :lang="quoteLang"
      :class="[
        'font-serif font-reading-light text-[16px] leading-[1.6] text-secondary md:text-[18px] md:leading-[1.65]',
        quoteLang === 'en' && 'italic',
      ]"
    >
      <span class="block">{{ quote }}</span>
      <span
        v-if="source"
        class="mt-[7px] block font-sans font-ui-regular text-[13px] leading-normal text-metadata"
      >
        {{ source }}
      </span>
    </blockquote>
    <button
      v-if="isRandom || isHitokoto"
      type="button"
      class="-mr-2 inline-flex min-h-10 w-10 items-center justify-center rounded-[2px] border-0 bg-transparent p-0 text-secondary transition-[transform,color,background-color] duration-160 ease-ink hover:bg-inset hover:text-ink active:scale-[0.985] md:min-h-9 md:w-8 lg:mr-0"
      :disabled="loading"
      :aria-label="t(locale, 'epigraphRefresh')"
      @click="refresh"
    >
      <RefreshCw :size="16" :stroke-width="1.65" class="size-4 shrink-0" aria-hidden="true" />
    </button>
  </div>
</template>
