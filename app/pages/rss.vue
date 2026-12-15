<script setup lang="ts">
import { t } from "#shared/i18n";
import { copyText } from "~/utils/copy";

definePageMeta({ layout: "public" });

const { ready, locale, baseUrl } = usePublicSite();
await ready;

const title = computed(() => t(locale.value, "feedDialogTitle"));
const feeds = computed(() =>
  (["rss", "atom"] as const).map((format) => ({
    format,
    url: new URL(`/${format}.xml`, baseUrl.value).href,
    label: t(locale.value, format === "rss" ? "feedRssUrl" : "feedAtomUrl"),
  })),
);

usePublicHead(() => ({ title: title.value }));

function handleCopy(event: MouseEvent, url: string) {
  if (event.currentTarget instanceof HTMLElement) {
    void copyText(event.currentTarget, url);
  }
}
</script>

<template>
  <div class="stream form-groups">
    <header>
      <h1 class="page-title">{{ title }}</h1>
      <p class="entry-excerpt">{{ t(locale, "feedDescription") }}</p>
    </header>
    <section v-for="feed in feeds" :key="feed.format" class="form-stack">
      <h2 class="section-title">{{ feed.label }}</h2>
      <code class="feed-preview">{{ feed.url }}</code>
      <div class="od-cluster">
        <button type="button" class="button" @click="handleCopy($event, feed.url)">
          {{ t(locale, "feedCopyUrl") }}
        </button>
        <a class="quiet" :href="feed.url" target="_blank" rel="noopener">
          {{ t(locale, "feedOpenXml") }}
        </a>
      </div>
    </section>
  </div>
</template>
