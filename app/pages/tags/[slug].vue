<script setup lang="ts">
import { t } from "#shared/i18n";
import type { PublicTagDetailResponse } from "#shared/lib/public-types";
import PostStream from "~/components/public/PostStream.vue";

definePageMeta({ layout: "public" });

const route = useRoute();
const { ready, locale } = usePublicSite();
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const [, { data, error }] = await Promise.all([
  ready,
  useAsyncData<PublicTagDetailResponse>(
    () => `public-tag-${slug.value}`,
    () =>
      requestFetch<PublicTagDetailResponse>(`/api/public/tags/${encodeURIComponent(slug.value)}`),
    { watch: [slug] },
  ),
]);

if (error.value || !data.value) {
  throw createError({
    statusCode: error.value?.statusCode ?? 404,
    statusMessage: error.value?.statusMessage ?? "Not Found",
    fatal: true,
  });
}

watch(error, (nextError) => {
  if (import.meta.client && nextError) {
    showError(
      createError({
        statusCode: nextError.statusCode ?? 404,
        statusMessage: nextError.statusMessage ?? "Not Found",
        fatal: true,
      }),
    );
  }
});

const title = computed(() => (data.value ? `#${data.value.tag.name}` : ""));
usePublicHead(() => ({ title: title.value }));
</script>

<template>
  <div v-if="data" class="mx-auto min-w-0 max-w-[var(--stream)]">
    <header class="mb-8">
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
      <NuxtLink
        class="mt-1.5 inline-flex min-h-[34px] items-center justify-center gap-1.5 font-sans font-ui-medium text-[14px] leading-normal tracking-[0.02em] text-secondary no-underline transition-colors duration-160 ease-ink hover:text-ink hover:underline"
        to="/categories"
      >
        {{ t(locale, "browseAll") }}
      </NuxtLink>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
