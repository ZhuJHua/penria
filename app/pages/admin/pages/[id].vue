<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { Button, FeedbackNote, Heading } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed, onMounted, ref, watch } from "vue";
import { t } from "#shared/i18n/admin";
import type { PageDto } from "#shared/schema";
import SessionNotice from "~/components/admin/SessionNotice.vue";
import LinkButton from "~/components/app/LinkButton.vue";
import { EDITOR_UI } from "~/components/editor/editor-helpers";
import PageEditorWorkspace from "~/components/editor/PageEditorWorkspace.vue";
import { useSiteStore } from "~/stores/site";
import { AdminApiError, adminApi } from "~/utils/admin-api";

definePageMeta({
  layout: "admin",
  key: "page-editor",
});

const route = useRoute();
const router = useRouter();
const { locale } = storeToRefs(useSiteStore());
const pageId = computed(() => String(route.params.id ?? ""));

useHead(() => ({
  title: t(locale.value, pageId.value === "new" ? "newPage" : "navPages"),
}));

type LoadState =
  | { status: "loading" }
  | { status: "unauthorized" }
  | { status: "not_found" }
  | { status: "error" }
  | { status: "ready"; session: number; page?: PageDto };

const state = ref<LoadState>({ status: "loading" });
let loadToken = 0;
let createdId: string | undefined;

// Keep the active editor mounted across the first save.
function onCreated(id: string) {
  createdId = id;
  void router.replace(`/admin/pages/${encodeURIComponent(id)}`);
}

async function loadPage() {
  const id = pageId.value;
  createdId = undefined;
  if (!id) {
    state.value = { status: "not_found" };
    return;
  }
  const token = ++loadToken;
  if (id === "new") {
    state.value = { status: "ready", session: token };
    return;
  }
  state.value = { status: "loading" };
  try {
    const result = await adminApi.getPage(id);
    if (token !== loadToken) return;
    state.value = { status: "ready", session: token, page: result.page };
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

watch(pageId, (id) => {
  if (import.meta.client && id !== createdId) {
    void loadPage();
  }
});
</script>

<template>
  <div v-if="state.status === 'loading'" :class="EDITOR_UI.desk">
    <p class="text-metadata py-5">{{ t(locale, "loading") }}</p>
  </div>

  <div v-else-if="state.status === 'unauthorized'" :class="EDITOR_UI.desk">
    <SessionNotice />
  </div>

  <div v-else-if="state.status === 'error'" :class="[EDITOR_UI.desk, 'grid gap-4 content-start']">
    <FeedbackNote tone="error" role="alert">
      {{ t(locale, "loadFailed") }}
    </FeedbackNote>
    <div class="flex flex-wrap items-center gap-2">
      <Button @click="void loadPage()">
        <RefreshCw :size="14" class="shrink-0" aria-hidden="true" />
        {{ t(locale, "retry") }}
      </Button>
      <LinkButton href="/admin/pages">
        {{ t(locale, "navPages") }}
      </LinkButton>
    </div>
  </div>

  <div
    v-else-if="state.status === 'not_found'"
    :class="[EDITOR_UI.desk, 'grid gap-4 content-start']"
  >
    <Heading :level="1">{{ t(locale, "notFoundTitle") }}</Heading>
    <div>
      <LinkButton href="/admin/pages">
        {{ t(locale, "navPages") }}
      </LinkButton>
    </div>
  </div>

  <PageEditorWorkspace v-else :key="state.session" :initial="state.page" @created="onCreated" />
</template>
