<script setup lang="ts">
import { storeToRefs } from "pinia";
import type { PublicTagDetailResponse } from "#shared/contracts";
import PostStream from "~/components/public/PostStream.vue";
import { useSiteStore } from "~/stores/site";

definePageMeta({ layout: "public", publicRail: "sidebar", viewTransition: true });

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const requestFetch = useRequestFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const { data, error } = await useAsyncData<PublicTagDetailResponse>(
  () => `public-tag-${slug.value}`,
  () => requestFetch<PublicTagDetailResponse>(`/api/public/tags/${encodeURIComponent(slug.value)}`),
  {
    watch: [slug],
    getCachedData: (key, app) => app.payload.data[key] ?? app.static.data[key],
  },
);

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
  <div v-if="data" class="min-w-0">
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
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
