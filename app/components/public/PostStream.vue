<script setup lang="ts">
import { vForesight } from "@foresightjs/vue";
import { Lock } from "@lucide/vue";
import { storeToRefs } from "pinia";
import type { PublicPostSummary } from "#shared/contracts";
import { detectTextLang, formatIsoDate, type Locale, t } from "#shared/i18n";
import MotifPinIcon from "~/components/public/motif/MotifPinIcon.vue";
import PostMetadata from "~/components/public/PostMetadata.vue";
import { useSiteStore } from "~/stores/site";
import { morphingPostSlug } from "~/utils/post-morph";

const props = defineProps<{
  posts: readonly PublicPostSummary[];
  locale: Locale;
  showPins?: boolean;
}>();

const { effectiveMotif } = storeToRefs(useSiteStore());
const { prefetchLink } = usePublicPrefetch();

// Rise on first load and pagination; page transitions already animate in-app entries.
const rising = ref(import.meta.server || useNuxtApp().isHydrating === true);
watch(
  () => props.posts,
  () => {
    rising.value = true;
  },
);
</script>

<template>
  <p v-if="posts.length === 0" class="py-5 text-metadata">{{ t(locale, "homeEmpty") }}</p>
  <div v-else :class="['divide-y divide-hairline', rising && 'ink-rise']">
    <article
      v-for="(post, index) in posts"
      :key="post.id"
      :style="{ '--rise-index': Math.min(index, 6) }"
      class="py-6 transition-[border-color] duration-180 ease-out first:pt-0 md:py-7 md:first:pt-0"
    >
      <p
        v-if="showPins && !post.passwordProtected && post.pinned"
        class="mb-2 inline-flex items-center text-[12px] leading-normal tracking-[0.08em] text-metadata"
      >
        <MotifPinIcon v-if="effectiveMotif" :motif="effectiveMotif" class="mr-1.5" />
        {{ t(locale, "pinnedNote") }}
      </p>
      <h2
        :lang="detectTextLang(post.title, locale)"
        :class="[
          'w-fit font-serif font-reading-semibold text-[22px] leading-[1.4] [overflow-wrap:anywhere]',
          detectTextLang(post.title, locale) === 'en'
            ? 'tracking-normal md:text-[26px] md:tracking-[-0.015em] [text-wrap:pretty]'
            : 'tracking-normal md:text-[25px]',
          morphingPostSlug === post.slug && 'vt-post-title',
        ]"
      >
        <NuxtLink
          v-foresight="prefetchLink(`/posts/${encodeURIComponent(post.slug)}`, 12)"
          :to="`/posts/${encodeURIComponent(post.slug)}`"
        >
          <span
            v-if="post.passwordProtected"
            class="mr-2 inline-flex align-baseline text-metadata"
            :aria-label="t(locale, 'protectedPost')"
            role="img"
          >
            <Lock :size="16" class="size-4 shrink-0" aria-hidden="true" />
          </span>
          <span class="ink-link">{{ post.title || t(locale, "untitled") }}</span>
        </NuxtLink>
      </h2>
      <p
        v-if="!post.passwordProtected && post.excerpt"
        :lang="detectTextLang(post.excerpt, locale)"
        :class="[
          'mt-2.5 mb-4 font-serif font-reading-regular text-[16px] text-secondary [overflow-wrap:anywhere]',
          detectTextLang(post.excerpt, locale) === 'en' ? 'leading-[1.6]' : 'leading-[1.75]',
        ]"
      >
        {{ post.excerpt }}
      </p>
      <time
        v-if="post.passwordProtected"
        class="mt-3 block font-sans font-ui-regular text-[12.5px] leading-[1.65] text-metadata tabular-nums md:text-[13px]"
        :datetime="post.publishedAt ?? undefined"
      >
        {{ post.publishedAt ? formatIsoDate(post.publishedAt) : "" }}
      </time>
      <PostMetadata
        v-else
        :class="!post.excerpt && 'mt-3'"
        :post="post"
        :locale="locale"
        show-category
      />
    </article>
  </div>
</template>
