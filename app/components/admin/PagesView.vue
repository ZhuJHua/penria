<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import {
  Button,
  ConfirmDialog,
  type DialogFeedback,
  FeedbackNote,
  Heading,
  Icon,
  Stamp,
} from "@penria/ui";
import { storeToRefs } from "pinia";
import { onMounted, ref } from "vue";
import { t } from "#shared/i18n/admin";
import type { PageDto } from "#shared/schema";
import LinkButton from "~/components/app/LinkButton.vue";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import SessionNotice from "./SessionNotice.vue";

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();
const items = ref<PageDto[]>([]);
const loading = ref(true);
const busy = ref(false);
const loadError = ref(false);
const unauthorized = ref(false);
const pendingDelete = ref<PageDto | null>(null);
const deleteFeedback = ref<DialogFeedback | null>(null);
const deleteReturnFocus = ref<HTMLElement | null>(null);

async function loadPages() {
  loading.value = true;
  loadError.value = false;
  try {
    const { pages } = await adminApi.listPages();
    items.value = pages;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      unauthorized.value = true;
    } else {
      loadError.value = true;
    }
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void loadPages();
});

function neighbourLink(id: string): HTMLElement | null {
  const index = items.value.findIndex((page) => page.id === id);
  const neighbour = items.value[index + 1] ?? items.value[index - 1];
  return document.querySelector<HTMLElement>(
    neighbour ? `[data-page-row="${neighbour.id}"] a` : "#new-page-link",
  );
}

function openDelete(page: PageDto) {
  deleteReturnFocus.value = null;
  deleteFeedback.value = null;
  pendingDelete.value = page;
}

function closeDelete() {
  if (busy.value) return;
  deleteFeedback.value = null;
  pendingDelete.value = null;
}

async function confirmRemove() {
  if (!pendingDelete.value) return;
  const target = pendingDelete.value;
  busy.value = true;
  deleteFeedback.value = null;
  try {
    await adminApi.deletePage(target.id);
    deleteReturnFocus.value = neighbourLink(target.id);
    items.value = items.value.filter((page) => page.id !== target.id);
    pendingDelete.value = null;
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      pendingDelete.value = null;
      unauthorized.value = true;
    } else {
      deleteFeedback.value = {
        tone: "error",
        message: err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"),
      };
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section>
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <Heading :level="1">
        {{ t(locale, "navPages") }}
      </Heading>
      <LinkButton id="new-page-link" variant="primary" href="/admin/pages/new">
        {{ t(locale, "newPage") }}
      </LinkButton>
    </div>

    <SessionNotice v-if="unauthorized" />

    <template v-else>
      <div v-if="loadError" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadPages">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>
      <p v-else-if="loading" class="text-metadata py-5">
        {{ t(locale, "loading") }}
      </p>
      <p v-else-if="!items.length" class="text-metadata py-5">
        {{ t(locale, "pagesEmpty") }}
      </p>

      <!-- A deleted row leaves at once, and the rows below glide up into its place. -->
      <TransitionGroup
        v-else
        tag="ul"
        class="list-none m-0 p-0"
        leave-active-class="hidden!"
        move-class="transition-transform! ease-ink!"
      >
        <li
          v-for="page in items"
          :key="page.id"
          :data-page-row="page.id"
          class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-1.5 md:gap-x-6 md:gap-y-2 items-baseline border-b border-hairline py-3.5 transition-colors duration-theme ease-out"
        >
          <div class="grid gap-[3px] content-start min-w-0 wrap-anywhere">
            <NuxtLink
              class="block font-serif font-reading-semibold text-heading-sm/[1.5] text-ink no-underline hover:underline wrap-anywhere"
              :to="`/admin/pages/${encodeURIComponent(page.id)}`"
            >
              {{ page.title }}
            </NuxtLink>
            <div class="flex flex-wrap items-center gap-2 min-w-0 type-meta">
              <a
                class="font-mono hover:text-ink hover:underline"
                :href="`/${page.slug}${page.status === 'draft' ? '?preview=draft' : ''}`"
              >
                /{{ page.slug }}
              </a>
              <Stamp>
                {{ t(locale, page.status === "draft" ? "pageDraft" : "adminStatusPublished") }}
              </Stamp>
              <Stamp v-if="page.showInNav">{{ t(locale, "showInNav") }}</Stamp>
              <Stamp v-if="page.allowComments">
                {{ t(locale, "editorMetaAllowComments") }}
              </Stamp>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-start md:justify-end gap-3 min-w-0">
            <NuxtLink
              class="inline-flex items-center justify-center gap-1.5 min-h-quiet p-0 border-0 bg-transparent text-secondary text-control/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:text-ink hover:underline transition-colors duration-fast ease-ink"
              :to="`/admin/pages/${encodeURIComponent(page.id)}`"
            >
              {{ t(locale, "edit") }}
            </NuxtLink>
            <Button variant="quiet" :disabled="busy" @click="openDelete(page)">
              {{ t(locale, "delete") }}
            </Button>
          </div>
        </li>
      </TransitionGroup>
    </template>

    <ConfirmDialog
      :open="pendingDelete !== null"
      :title="t(locale, 'delete')"
      :message="t(locale, 'contentDelete')"
      :feedback="deleteFeedback"
      destructive
      :busy="busy"
      :return-focus-to="deleteReturnFocus"
      @close="closeDelete"
      @confirm="confirmRemove"
    />
  </section>
</template>
