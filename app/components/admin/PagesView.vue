<script setup lang="ts">
import { onMounted, ref } from "vue";
import { t } from "#shared/i18n";
import type { PageDto } from "#shared/schema";
import { Button, ConfirmDialog, SemanticStamp } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import SessionNotice from "./SessionNotice.vue";

const { locale, toast } = useAdminLocale();
const items = ref<PageDto[]>([]);
const busy = ref(true);
const error = ref(false);
const unauthorized = ref(false);
const pendingDelete = ref<PageDto | null>(null);

onMounted(async () => {
  try {
    const { pages } = await adminApi.listPages();
    items.value = pages;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      unauthorized.value = true;
    } else {
      error.value = true;
    }
  } finally {
    busy.value = false;
  }
});

async function confirmRemove() {
  if (!pendingDelete.value) return;
  const target = pendingDelete.value;
  busy.value = true;
  error.value = false;
  try {
    await adminApi.deletePage(target.id);
    items.value = items.value.filter((page) => page.id !== target.id);
    pendingDelete.value = null;
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      pendingDelete.value = null;
      unauthorized.value = true;
    } else {
      error.value = true;
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section>
    <div class="page-head desk-heading">
      <h1 class="page-title">{{ t(locale, "navPages") }}</h1>
      <NuxtLink class="button primary" to="/admin/pages/new">
        {{ t(locale, "newPage") }}
      </NuxtLink>
    </div>

    <SessionNotice v-if="unauthorized" />

    <template v-else>
      <p v-if="error" role="alert" data-tone="error">
        {{ t(locale, "errorGeneric") }}
      </p>
      <p v-else-if="!items.length" class="empty">
        {{ t(locale, busy ? "loading" : "pagesEmpty") }}
      </p>

      <ul class="desk-list">
        <li v-for="page in items" :key="page.id" class="desk-row">
          <div class="od-field">
            <NuxtLink
              class="desk-article desk-title-link"
              :to="`/admin/pages/${encodeURIComponent(page.id)}`"
            >
              {{ page.title }}
            </NuxtLink>
            <div class="od-cluster meta">
              <a :href="`/${page.slug}${page.status === 'draft' ? '?preview=draft' : ''}`">
                /{{ page.slug }}
              </a>
              <SemanticStamp>
                {{ t(locale, page.status === "draft" ? "pageDraft" : "adminStatusPublished") }}
              </SemanticStamp>
              <SemanticStamp v-if="page.showInNav">{{ t(locale, "showInNav") }}</SemanticStamp>
              <SemanticStamp v-if="page.allowComments">
                {{ t(locale, "editorMetaAllowComments") }}
              </SemanticStamp>
            </div>
          </div>
          <div class="od-cluster">
            <NuxtLink class="quiet" :to="`/admin/pages/${encodeURIComponent(page.id)}`">
              {{ t(locale, "edit") }}
            </NuxtLink>
            <Button variant="quiet" :disabled="busy" @click="pendingDelete = page">
              {{ t(locale, "delete") }}
            </Button>
          </div>
        </li>
      </ul>
    </template>

    <ConfirmDialog
      :open="pendingDelete !== null"
      :title="t(locale, 'delete')"
      :message="t(locale, 'contentDelete')"
      destructive
      :busy="busy"
      @close="pendingDelete = null"
      @confirm="confirmRemove"
    />
  </section>
</template>
