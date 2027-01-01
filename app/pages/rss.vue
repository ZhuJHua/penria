<script setup lang="ts">
import { Button, Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import { t } from "#shared/i18n";
import { useSiteStore } from "~/stores/site";
import { copyToClipboard } from "~/utils/format";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const { locale, baseUrl } = storeToRefs(useSiteStore());

const copyResult = ref<{ format: string; label: "copied" | "copyFailed" } | null>(null);
let copyTimer: number | undefined;

const title = computed(() => t(locale.value, "feedDialogTitle"));
const feeds = computed(() =>
  (["rss", "atom"] as const).map((format) => ({
    format,
    url: new URL(`/${format}.xml`, baseUrl.value).href,
    label: t(locale.value, format === "rss" ? "feedRssUrl" : "feedAtomUrl"),
  })),
);

usePublicHead(() => ({ title: title.value }));

async function copyFeedUrl(format: string, url: string) {
  const copied = await copyToClipboard(url);
  copyResult.value = { format, label: copied ? "copied" : "copyFailed" };
  window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => {
    copyResult.value = null;
  }, 1800);
}
</script>

<template>
  <div class="grid min-w-0 content-start gap-8">
    <header>
      <Heading :level="1">
        {{ title }}
      </Heading>
      <p
        :class="[
          'mt-2.5 mb-4 font-serif font-reading-regular text-body text-secondary [overflow-wrap:anywhere]',
          locale === 'en' ? 'leading-[1.6]' : 'leading-[1.75]',
        ]"
      >
        {{ t(locale, "feedDescription") }}
      </p>
    </header>
    <section v-for="feed in feeds" :key="feed.format" class="grid content-start gap-4">
      <Heading :level="2">
        {{ feed.label }}
      </Heading>
      <code
        class="block max-h-[42vh] overflow-auto bg-inset p-3.5 font-mono text-meta leading-[1.6] font-normal whitespace-pre-wrap text-secondary [overflow-wrap:anywhere]"
      >
        {{ feed.url }}
      </code>
      <div class="flex flex-wrap items-center gap-2">
        <Button aria-live="polite" @click="copyFeedUrl(feed.format, feed.url)">
          {{ t(locale, copyResult?.format === feed.format ? copyResult.label : "feedCopyUrl") }}
        </Button>
        <a
          class="inline-flex min-h-touch items-center justify-center gap-1.5 font-sans font-ui-medium text-control leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-fast ease-ink hover:text-ink hover:underline md:min-h-quiet"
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
