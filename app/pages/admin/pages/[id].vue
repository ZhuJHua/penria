<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { computed, onMounted, ref, watch } from "vue";
import { t } from "#shared/i18n";
import type { PageDto } from "#shared/schema";
import EditorSessionNotice from "~/components/editor/EditorSessionNotice.vue";
import { EDITOR_UI, useEditorLocale } from "~/components/editor/editor-helpers";
import PageEditorWorkspace from "~/components/editor/PageEditorWorkspace.vue";
import { AdminApiError, adminApi } from "~/utils/admin-api";

definePageMeta({
  layout: "admin",
});

const route = useRoute();
const locale = useEditorLocale();
const pageId = computed(() => String(route.params.id ?? ""));

useHead(() => ({
  title: t(locale.value, "navPages"),
}));

type LoadState =
  | { status: "loading" }
  | { status: "unauthorized" }
  | { status: "not_found" }
  | { status: "error" }
  | { status: "ready"; page: PageDto };

const state = ref<LoadState>({ status: "loading" });
let loadToken = 0;

async function loadPage() {
  const id = pageId.value;
  if (!id) {
    state.value = { status: "not_found" };
    return;
  }
  const token = ++loadToken;
  state.value = { status: "loading" };
  try {
    const result = await adminApi.getPage(id);
    if (token !== loadToken) return;
    state.value = { status: "ready", page: result.page };
  } catch (error) {
    if (token !== loadToken) return;
    if (error instanceof AdminApiError && error.status === 401) {
      state.value = { status: "unauthorized" };
    } else if (error instanceof AdminApiError && error.status === 404) {
      state.value = { status: "not_found" };
    } else {
      state.value = { status: "error" };
    }
  }
}

onMounted(() => {
  void loadPage();
});

watch(pageId, () => {
  if (import.meta.client) {
    void loadPage();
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
      <button type="button" :class="EDITOR_UI.button" @click="void loadPage()">
        <RefreshCw :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "retry") }}
      </button>
      <a :class="EDITOR_UI.button" href="/admin/pages">
        {{ t(locale, "navPages") }}
      </a>
    </div>
  </div>

  <div
    v-else-if="state.status === 'not_found'"
    :class="[EDITOR_UI.desk, 'grid gap-4 content-start']"
  >
    <h1 :class="EDITOR_UI.pageTitle">{{ t(locale, "notFoundTitle") }}</h1>
    <div>
      <a :class="EDITOR_UI.button" href="/admin/pages">
        {{ t(locale, "navPages") }}
      </a>
    </div>
  </div>

  <PageEditorWorkspace v-else :key="state.page.id" :initial="state.page" />
</template>
