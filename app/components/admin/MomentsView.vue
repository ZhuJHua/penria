<script setup lang="ts">
import { Lock, Pin } from "lucide-vue-next";
import { onMounted, ref, watch } from "vue";
import { formatIsoDate, t } from "#shared/i18n";
import type { Moment } from "#shared/schema";
import { Button, ConfirmDialog, Icon } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import MomentComposer from "./MomentComposer.vue";
import SessionNotice from "./SessionNotice.vue";

const { locale } = useAdminLocale();
const items = ref<Moment[]>([]);
const editing = ref<Moment | null>(null);
const conflict = ref(false);
const page = ref(1);
const composerKey = ref(0);
const revision = ref(0);
const busy = ref(false);
const failed = ref(false);
const unauthorized = ref(false);
const writeUnauthorized = ref(false);
const loading = ref(true);
const pendingDelete = ref<Moment | null>(null);

let reqSeq = 0;

async function fetchMoments() {
  const seq = ++reqSeq;
  loading.value = true;
  try {
    const { moments } = await adminApi.listMoments(page.value);
    if (seq !== reqSeq) return;
    if (!moments.length && page.value > 1) {
      page.value = page.value - 1;
      return;
    }
    items.value = moments;
  } catch (error) {
    if (seq !== reqSeq) return;
    if (error instanceof AdminApiError && error.status === 401) {
      unauthorized.value = true;
    } else {
      failed.value = true;
    }
  } finally {
    if (seq === reqSeq) loading.value = false;
  }
}

onMounted(() => {
  void fetchMoments();
});

watch([page, revision], () => {
  if (typeof window !== "undefined") {
    void fetchMoments();
  }
});

async function commit(action: () => Promise<unknown>, reset = false) {
  busy.value = true;
  failed.value = false;
  conflict.value = false;
  writeUnauthorized.value = false;
  try {
    await action();
    editing.value = null;
    if (reset) {
      page.value = 1;
      composerKey.value += 1;
    }
    revision.value += 1;
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      writeUnauthorized.value = true;
    } else if (error instanceof AdminApiError && error.code === "moment_conflict") {
      conflict.value = true;
    } else {
      failed.value = true;
    }
  } finally {
    busy.value = false;
  }
}

async function confirmDeleteMoment() {
  if (!pendingDelete.value) return;
  const target = pendingDelete.value;
  pendingDelete.value = null;
  await commit(() => adminApi.deleteMoment(target.id));
}
</script>

<template>
  <section>
    <header class="page-head">
      <h1 class="page-title">{{ t(locale, "navMoments") }}</h1>
    </header>

    <SessionNotice v-if="unauthorized" />

    <template v-else>
      <SessionNotice v-if="writeUnauthorized" />
      <p v-if="failed" role="alert" data-tone="error">
        {{ t(locale, "errorGeneric") }}
      </p>

      <div v-if="conflict" role="alert" class="od-cluster">
        {{ t(locale, "momentConflict") }}
        <Button
          @click="
            editing = null;
            conflict = false;
            revision += 1;
          "
        >
          {{ t(locale, "reloadMoments") }}
        </Button>
      </div>

      <div :hidden="Boolean(editing)">
        <MomentComposer :key="composerKey" :busy="busy" :commit="commit" />
      </div>

      <p v-if="loading" class="empty">{{ t(locale, "loading") }}</p>
      <p v-else-if="!items.length" class="empty">{{ t(locale, "momentsEmpty") }}</p>

      <ul class="desk-list">
        <li v-for="item in items" :key="item.id" class="desk-moment">
          <MomentComposer
            v-if="editing?.id === item.id"
            :note="editing"
            :busy="busy"
            :commit="commit"
            :cancel="() => (editing = null)"
          />
          <template v-else>
            <div class="od-cluster meta">
              <time :datetime="item.createdAt">{{ formatIsoDate(item.createdAt) }}</time>
              <Icon v-if="item.pinned" :icon="Pin" :size="14" />
              <Icon v-if="item.visibility === 'private'" :icon="Lock" :size="14" />
              <span>{{ item.tags.map((tag) => `#${tag}`).join(" ") }}</span>
            </div>
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div class="penria-prose" v-html="item.contentHtml" />
            <fieldset class="od-cluster" :disabled="busy || Boolean(editing)">
              <Button variant="quiet" @click="editing = item">
                {{ t(locale, "edit") }}
              </Button>
              <Button
                variant="quiet"
                :aria-pressed="item.pinned"
                @click="
                  commit(() =>
                    adminApi.updateMoment(item.id, {
                      expectedUpdatedAt: item.updatedAt,
                      pinned: !item.pinned,
                    }),
                  )
                "
              >
                {{ t(locale, item.pinned ? "unpinMoment" : "pinMoment") }}
              </Button>
              <Button
                variant="quiet"
                :aria-pressed="item.visibility === 'private'"
                @click="
                  commit(() =>
                    adminApi.updateMoment(item.id, {
                      expectedUpdatedAt: item.updatedAt,
                      visibility: item.visibility === 'private' ? 'public' : 'private',
                    }),
                  )
                "
              >
                {{ t(locale, item.visibility === "private" ? "visibilityPublic" : "momentOnlyMe") }}
              </Button>
              <Button variant="quiet" @click="pendingDelete = item">
                {{ t(locale, "delete") }}
              </Button>
            </fieldset>
          </template>
        </li>
      </ul>

      <fieldset class="od-cluster" :disabled="Boolean(editing) || busy || loading">
        <Button v-if="page > 1" variant="quiet" @click="page = page - 1">
          {{ t(locale, "paginationPrev") }}
        </Button>
        <Button v-if="items.length === 20" variant="quiet" @click="page = page + 1">
          {{ t(locale, "paginationNext") }}
        </Button>
      </fieldset>
    </template>

    <ConfirmDialog
      :open="pendingDelete !== null"
      :title="t(locale, 'delete')"
      :message="t(locale, 'contentDelete')"
      destructive
      :busy="busy"
      @close="pendingDelete = null"
      @confirm="confirmDeleteMoment"
    />
  </section>
</template>
