<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { t } from "#shared/i18n";
import EditorSessionNotice from "~/components/editor/EditorSessionNotice.vue";
import { EDITOR_UI, useEditorLocale } from "~/components/editor/editor-helpers";
import PostEditorWorkspace from "~/components/editor/PostEditorWorkspace.vue";
import {
  AdminApiError,
  type AdminPostDetail,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  type TagRecord,
} from "~/utils/admin-api";

definePageMeta({
  layout: "admin",
  key: "post-editor",
});

const route = useRoute();
const router = useRouter();
const locale = useEditorLocale();

const postId = computed(() => {
  const id = String(route.params.id ?? "");
  return id.toLowerCase() === "new" ? "new" : id;
});
const initialPreview = computed(() => {
  const raw = route.query.preview;
  return raw === "draft" || raw === "published";
});

useHead(() => ({
  title: t(locale.value, postId.value === "new" ? "adminNewArticle" : "editorPageTitle"),
}));

type LoadState =
  | { status: "loading" }
  | { status: "unauthorized" }
  | { status: "not_found" }
  | { status: "error" }
  | {
      status: "ready";
      post: AdminPostDetail | null;
      categories: CategoryRecord[];
      categoryTree: CategoryTreeNode[];
      tags: TagRecord[];
    };

const state = ref<LoadState>({ status: "loading" });
let loadToken = 0;
let createdId: string | undefined;

// Keep the active editor and its pending edits mounted across the first autosave.
function onCreated(id: string) {
  createdId = id;
  void router.replace(`/admin/posts/${encodeURIComponent(id)}`);
}

async function loadPost() {
  const id = postId.value;
  createdId = undefined;
  if (!id) {
    state.value = { status: "not_found" };
    return;
  }
  const token = ++loadToken;
  state.value = { status: "loading" };
  try {
    const [postRes, taxRes] = await Promise.all([
      id === "new" ? null : adminApi.getPost(id),
      adminApi.getTaxonomy(),
    ]);
    if (token !== loadToken) return;
    state.value = {
      status: "ready",
      post: postRes?.post ?? null,
      categories: taxRes.categories,
      categoryTree: taxRes.categoryTree,
      tags: taxRes.tags,
    };
  } catch (error) {
    if (token !== loadToken) return;
    if (error instanceof AdminApiError && error.status === 401) {
      state.value = { status: "unauthorized" };
    } else if (error instanceof AdminApiError && error.status === 404) {
      state.value = { status: "not_found" };
    } else if (id === "new") {
      state.value = { status: "ready", post: null, categories: [], categoryTree: [], tags: [] };
    } else {
      state.value = { status: "error" };
    }
  }
}

onMounted(() => {
  void loadPost();
});

watch(postId, (id) => {
  if (import.meta.client && id !== createdId) {
    void loadPost();
  }
});
</script>

<template>
  <div v-if="state.status === 'loading'" :class="EDITOR_UI.desk">
    <p class="text-metadata py-5">{{ t(locale, "loading") }}</p>
  </div>

  <div v-else-if="state.status === 'unauthorized'" :class="EDITOR_UI.desk">
    <EditorSessionNotice :locale="locale" />
  </div>

  <div v-else-if="state.status === 'error'" :class="[EDITOR_UI.desk, 'grid gap-4 content-start']">
    <p :class="EDITOR_UI.feedbackError" data-tone="error" role="alert">
      {{ t(locale, "loadFailed") }}
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" :class="EDITOR_UI.button" @click="void loadPost()">
        <RefreshCw :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "retry") }}
      </button>
      <a :class="EDITOR_UI.button" href="/admin">
        {{ t(locale, "navArticles") }}
      </a>
    </div>
  </div>

  <div
    v-else-if="state.status === 'not_found'"
    :class="[EDITOR_UI.desk, 'grid gap-4 content-start']"
  >
    <h1 :class="EDITOR_UI.pageTitle">{{ t(locale, "draftNotFound") }}</h1>
    <div>
      <a :class="EDITOR_UI.button" href="/admin">
        {{ t(locale, "navArticles") }}
      </a>
    </div>
  </div>

  <PostEditorWorkspace
    v-else
    @created="onCreated"
    :initial-post="state.post"
    :categories="state.categories"
    :category-tree="state.categoryTree"
    :tags="state.tags"
    :initial-preview="initialPreview"
  />
</template>
