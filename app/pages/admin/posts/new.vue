<script setup lang="ts">
import { onMounted, ref } from "vue";
import { t } from "#shared/i18n";
import EditorSessionNotice from "~/components/editor/EditorSessionNotice.vue";
import { useEditorLocale } from "~/components/editor/editor-helpers";
import PostEditorWorkspace from "~/components/editor/PostEditorWorkspace.vue";
import {
  AdminApiError,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  type TagRecord,
} from "~/utils/admin-api";

definePageMeta({
  layout: "admin",
});

const locale = useEditorLocale();

useHead(() => ({
  title: t(locale.value, "adminNewArticle"),
}));

type LoadState =
  | { status: "loading" }
  | { status: "unauthorized" }
  | {
      status: "ready";
      categories: CategoryRecord[];
      categoryTree: CategoryTreeNode[];
      tags: TagRecord[];
    };

const state = ref<LoadState>({ status: "loading" });

onMounted(async () => {
  try {
    const res = await adminApi.getTaxonomy();
    state.value = {
      status: "ready",
      categories: res.categories,
      categoryTree: res.categoryTree,
      tags: res.tags,
    };
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      state.value = { status: "unauthorized" };
    } else {
      state.value = { status: "ready", categories: [], categoryTree: [], tags: [] };
    }
  }
});
</script>

<template>
  <div v-if="state.status === 'loading'" class="desk">
    <p class="empty">{{ t(locale, "loading") }}</p>
  </div>

  <div v-else-if="state.status === 'unauthorized'" class="desk">
    <EditorSessionNotice :locale="locale" />
  </div>

  <PostEditorWorkspace
    v-else
    :initial-post="null"
    :categories="state.categories"
    :category-tree="state.categoryTree"
    :tags="state.tags"
  />
</template>
