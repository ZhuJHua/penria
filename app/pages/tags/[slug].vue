<script setup lang="ts">
import { Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import type { PublicTagDetailResponse } from "#shared/contracts";
import PostStream from "~/components/public/PostStream.vue";
import { useSiteStore } from "~/stores/site";
import { tagRequest } from "~/utils/public-request";

definePageMeta({ layout: "public", publicRail: "sidebar" });

const route = useRoute();
const { locale } = storeToRefs(useSiteStore());
const publicFetch = usePublicFetch();

const slug = computed(() => String(route.params.slug ?? ""));

const { data, error } = await useAsyncData<PublicTagDetailResponse>(
  () => tagRequest(slug.value).key,
  () => publicFetch(tagRequest(slug.value)),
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
      <Heading :level="1">
        {{ title }}
      </Heading>
    </header>
    <PostStream :posts="data.posts" :locale="locale" />
  </div>
</template>
