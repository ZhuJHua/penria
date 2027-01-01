<script setup lang="ts">
import "~/assets/css/prose.css";
import { Lock, Pin, RefreshCw } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { onMounted, ref, watch } from "vue";
import { formatIsoDate, t } from "#shared/i18n/admin";
import type { Moment } from "#shared/schema";
import { Button, ConfirmDialog, FeedbackNote, Icon, PagerLabel, Tooltip } from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import MomentComposer from "./MomentComposer.vue";
import SessionNotice from "./SessionNotice.vue";

const { locale } = storeToRefs(useSiteStore());
const items = ref<Moment[]>([]);
const editing = ref<Moment | null>(null);
const conflict = ref(false);
const page = ref(1);
const composerKey = ref(0);
const revision = ref(0);
const busy = ref(false);
const loadFailed = ref(false);
const failed = ref(false);
const unauthorized = ref(false);
const writeUnauthorized = ref(false);
const loading = ref(true);
const pendingDelete = ref<Moment | null>(null);

let reqSeq = 0;

async function fetchMoments() {
  const seq = ++reqSeq;
  loading.value = true;
  loadFailed.value = false;
  try {
    const { moments } = await adminApi.listMoments(page.value);
    if (seq !== reqSeq) return;
    if (!moments.length && page.value > 1) {
      page.value = page.value - 1;
      return;
    }
    items.value = moments;
    failed.value = false;
  } catch (error) {
    if (seq !== reqSeq) return;
    if (error instanceof AdminApiError && error.status === 401) {
      unauthorized.value = true;
    } else {
      loadFailed.value = true;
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
    <header class="mb-8">
      <h1
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
        {{ t(locale, "navMoments") }}
      </h1>
    </header>

    <SessionNotice v-if="unauthorized" />

    <template v-else>
      <div v-if="writeUnauthorized" class="mb-4">
        <SessionNotice new-tab />
      </div>
      <div v-if="failed" class="mb-4">
        <FeedbackNote tone="error">{{ t(locale, "errorGeneric") }}</FeedbackNote>
      </div>

      <div
        v-if="conflict"
        class="mb-4 bg-inset border border-hairline rounded-control px-4 py-3.5 grid gap-3 content-start"
      >
        <FeedbackNote tone="warning">{{ t(locale, "momentConflict") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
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
      </div>

      <div :hidden="Boolean(editing)">
        <MomentComposer :key="composerKey" :busy="busy" :commit="commit" />
      </div>

      <div v-if="loadFailed && !items.length" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="fetchMoments">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>
      <template v-else>
        <div v-if="loadFailed" class="mb-4 grid gap-3 content-start">
          <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button @click="fetchMoments">
              <Icon :icon="RefreshCw" :size="14" />
              {{ t(locale, "retry") }}
            </Button>
          </div>
        </div>
        <p v-if="loading && !items.length" class="text-metadata py-5">{{ t(locale, "loading") }}</p>
        <p v-else-if="!items.length" class="text-metadata py-5">{{ t(locale, "momentsEmpty") }}</p>

        <ul v-else class="list-none m-0 p-0">
          <li
            v-for="item in items"
            :key="item.id"
            class="py-6 border-t border-hairline wrap-anywhere transition-colors duration-180 ease-out"
          >
            <MomentComposer
              v-if="editing?.id === item.id"
              :note="editing"
              :busy="busy"
              :commit="commit"
              :cancel="() => (editing = null)"
            />
            <template v-else>
              <div
                class="flex flex-wrap items-center gap-2 min-w-0 mb-2 text-[13px]/[1.65] font-sans text-metadata tabular-nums"
              >
                <time :datetime="item.createdAt">{{ formatIsoDate(item.createdAt) }}</time>
                <Tooltip v-if="item.pinned" :content="t(locale, 'pinned')">
                  <span
                    role="img"
                    class="inline-flex items-center"
                    :aria-label="t(locale, 'pinned')"
                  >
                    <Icon :icon="Pin" :size="14" />
                  </span>
                </Tooltip>
                <Tooltip v-if="item.visibility === 'private'" :content="t(locale, 'private')">
                  <span
                    role="img"
                    class="inline-flex items-center"
                    :aria-label="t(locale, 'private')"
                  >
                    <Icon :icon="Lock" :size="14" />
                  </span>
                </Tooltip>
                <span>{{ item.tags.map((tag) => `#${tag}`).join(" ") }}</span>
              </div>
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div class="penria-prose" v-html="item.contentHtml" />
              <fieldset
                class="border-0 m-0 p-0 min-w-0 mt-3 flex flex-wrap items-center gap-3"
                :disabled="busy || Boolean(editing)"
              >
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
                  {{
                    t(locale, item.visibility === "private" ? "visibilityPublic" : "momentOnlyMe")
                  }}
                </Button>
                <Button variant="quiet" @click="pendingDelete = item">
                  {{ t(locale, "delete") }}
                </Button>
              </fieldset>
            </template>
          </li>
        </ul>
      </template>

      <fieldset
        class="border-0 m-0 p-0 min-w-0 mt-4 flex flex-wrap items-center gap-3"
        :disabled="Boolean(editing) || busy || loading"
      >
        <Button v-if="page > 1" variant="quiet" @click="page = page - 1">
          <PagerLabel direction="prev">{{ t(locale, "paginationPrev") }}</PagerLabel>
        </Button>
        <Button v-if="items.length === 20" variant="quiet" @click="page = page + 1">
          <PagerLabel direction="next">{{ t(locale, "paginationNext") }}</PagerLabel>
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
