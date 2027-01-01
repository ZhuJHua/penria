<script setup lang="ts">
import { storeToRefs } from "pinia";
import type { ComponentPublicInstance } from "vue";
import { t } from "#shared/i18n";
import Button from "~/components/ui/Button.vue";
import { useSiteStore } from "~/stores/site";
import { cancelCopyFeedback, copyText } from "~/utils/copy";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const { locale, baseUrl } = storeToRefs(useSiteStore());

const copyButtonRefs = ref<ComponentPublicInstance[]>([]);

const title = computed(() => t(locale.value, "feedDialogTitle"));
const feeds = computed(() =>
  (["rss", "atom"] as const).map((format) => ({
    format,
    url: new URL(`/${format}.xml`, baseUrl.value).href,
    label: t(locale.value, format === "rss" ? "feedRssUrl" : "feedAtomUrl"),
  })),
);

usePublicHead(() => ({ title: title.value }));

watch(locale, (nextLocale) => {
  if (!import.meta.client) return;
  const label = t(nextLocale, "feedCopyUrl");
  for (const instance of copyButtonRefs.value) {
    const button = instance.$el;
    if (button instanceof HTMLElement) {
      cancelCopyFeedback(button);
      button.textContent = label;
    }
  }
});

function handleCopy(event: MouseEvent, url: string) {
  if (event.currentTarget instanceof HTMLElement) {
    void copyText(event.currentTarget, url);
  }
}
</script>

<template>
  <div class="grid min-w-0 content-start gap-8">
    <header>
      <h1
        :class="[
          'font-serif font-reading-semibold leading-[1.3] [overflow-wrap:anywhere] md:leading-[1.25]',
          locale === 'en'
            ? 'text-[clamp(27px,5vw+8px,37px)] tracking-[-0.02em]'
            : 'text-[clamp(26px,5vw+7px,36px)] tracking-normal',
        ]"
      >
        {{ title }}
      </h1>
      <p
        :class="[
          'mt-2.5 mb-4 font-serif font-reading-regular text-[16px] text-secondary [overflow-wrap:anywhere]',
          locale === 'en' ? 'leading-[1.6]' : 'leading-[1.75]',
        ]"
      >
        {{ t(locale, "feedDescription") }}
      </p>
    </header>
    <section v-for="feed in feeds" :key="feed.format" class="grid content-start gap-4">
      <h2
        class="font-serif font-reading-semibold text-[26px] leading-[1.4] [overflow-wrap:anywhere]"
      >
        {{ feed.label }}
      </h2>
      <code
        class="block max-h-[42vh] overflow-auto bg-inset p-3.5 font-mono text-[13px] leading-[1.6] font-normal whitespace-pre-wrap text-secondary [overflow-wrap:anywhere]"
      >
        {{ feed.url }}
      </code>
      <div class="flex flex-wrap items-center gap-2">
        <Button ref="copyButtonRefs" @click="handleCopy($event, feed.url)">
          {{ t(locale, "feedCopyUrl") }}
        </Button>
        <a
          class="inline-flex min-h-11 items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline md:min-h-[34px]"
          :href="feed.url"
          target="_blank"
          rel="noopener"
        >
          {{ t(locale, "feedOpenXml") }}
        </a>
      </div>
    </section>
  </div>
</template>
