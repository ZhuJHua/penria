<script setup lang="ts">
import { Lock } from "lucide-vue-next";
import { detectTextLang, formatIsoDate, type Locale, t } from "#shared/i18n";
import type { PublicPostSummary } from "#shared/lib/reader-types";
import PostMetadata from "~/components/public/PostMetadata.vue";

defineProps<{
  posts: readonly PublicPostSummary[];
  locale: Locale;
  showPins?: boolean;
}>();
</script>

<template>
  <p v-if="posts.length === 0" class="empty">{{ t(locale, "homeEmpty") }}</p>
  <article v-for="post in posts" :key="post.id" class="entry">
    <p v-if="showPins && !post.passwordProtected && post.pinned" class="entry-note">
      {{ t(locale, "pinnedNote") }}
    </p>
    <h2 class="entry-title" :lang="detectTextLang(post.title, locale)">
      <NuxtLink :to="`/posts/${encodeURIComponent(post.slug)}`">
        <span
          v-if="post.passwordProtected"
          class="lock-mark"
          :aria-label="t(locale, 'protectedPost')"
          role="img"
        >
          <Lock :size="16" :stroke-width="1.65" class="od-icon" aria-hidden="true" />
        </span>
        {{ post.title || t(locale, "untitled") }}
      </NuxtLink>
    </h2>
    <p
      v-if="!post.passwordProtected && post.excerpt"
      class="entry-excerpt"
      :lang="detectTextLang(post.excerpt, locale)"
    >
      {{ post.excerpt }}
    </p>
    <time v-if="post.passwordProtected" class="meta" :datetime="post.publishedAt ?? undefined">
      {{ post.publishedAt ? formatIsoDate(post.publishedAt) : "" }}
    </time>
    <PostMetadata v-else :post="post" :locale="locale" show-category />
  </article>
</template>
