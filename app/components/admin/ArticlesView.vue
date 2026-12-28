<script setup lang="ts">
import {
  BookOpen,
  CalendarX2,
  ExternalLink,
  Heart,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  Undo2,
} from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type {
  AdminPostSummary,
  AdminPostsListResponse,
  CategorySummary,
  CategoryTreeNode,
} from "#shared/contracts";
import { formatIsoDate, t, tf } from "#shared/i18n/admin";
import {
  ActionMenu,
  type ActionMenuEntry,
  Button,
  ConfirmDialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  FilterTabs,
  Icon,
  SemanticStamp,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { type FeedbackTone, useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { collectCategoryBranchIds, flattenCategoryTree } from "./format";
import SessionNotice from "./SessionNotice.vue";

const visibilityLabels = {
  public: "visibilityPublic",
  private: "visibilityPrivate",
  unlisted: "visibilityUnlisted",
} as const;

type StatusFilter = "all" | "published" | "draft" | "scheduled" | "archived";
const VALID_STATUSES = new Set<StatusFilter>([
  "all",
  "published",
  "draft",
  "scheduled",
  "archived",
]);

interface ArticlesSearch {
  status: StatusFilter;
  q: string;
  category: string;
}

const route = useRoute();
const router = useRouter();
const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

function parseRouteQuery(): ArticlesSearch {
  const rawStatus =
    typeof route.query.status === "string" ? (route.query.status as StatusFilter) : "all";
  return {
    status: VALID_STATUSES.has(rawStatus) ? rawStatus : "all",
    q: typeof route.query.q === "string" ? route.query.q : "",
    category: typeof route.query.category === "string" ? route.query.category : "",
  };
}

const filters = computed<ArticlesSearch>(parseRouteQuery);
const statusFilter = computed(() => filters.value.status);
const categoryFilter = computed(() => filters.value.category);
const urlQuery = computed(() => filters.value.q);

const searchInput = ref(urlQuery.value);
const data = ref<AdminPostsListResponse | null>(null);
const categories = ref<CategorySummary[]>([]);
const categoryTree = ref<CategoryTreeNode[]>([]);
const loadState = ref<"loading" | "ready" | "error" | "unauthorized">("loading");
const busy = ref(false);
const confirmState = ref<{
  kind: "withdraw" | "cancel_schedule" | "delete";
  post: AdminPostSummary;
  nextFocusId: string | null;
} | null>(null);
const confirmFeedback = ref<DialogFeedback | null>(null);
const confirmReturnFocus = ref<HTMLElement | null>(null);

let reqSeq = 0;
let mounted = true;
let searchTimer: number | null = null;

watch(urlQuery, (next) => {
  if (searchInput.value !== next) {
    searchInput.value = next;
  }
});

function updateSearch(patch: Partial<ArticlesSearch>) {
  const nextQuery: Record<string, string> = {};
  const merged: ArticlesSearch = { ...filters.value, ...patch };
  if (merged.status && merged.status !== "all") nextQuery.status = merged.status;
  if (merged.q.trim()) nextQuery.q = merged.q.trim();
  if (merged.category.trim()) nextQuery.category = merged.category.trim();
  void router.replace({ query: nextQuery });
}

watch(searchInput, (next) => {
  if (typeof window === "undefined") return;
  if (searchTimer !== null) {
    window.clearTimeout(searchTimer);
    searchTimer = null;
  }
  if (next === urlQuery.value) return;
  searchTimer = window.setTimeout(() => {
    searchTimer = null;
    updateSearch({ q: next });
  }, 220);
});

async function loadPosts() {
  const seq = ++reqSeq;
  if (loadState.value !== "ready") loadState.value = "loading";
  try {
    const postsRes = await adminApi.listPosts({ status: statusFilter.value, q: urlQuery.value });
    if (!mounted || seq !== reqSeq) return;
    data.value = postsRes;
    loadState.value = "ready";
  } catch (error) {
    if (!mounted || seq !== reqSeq) return;
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
      return;
    }
    loadState.value = "error";
  }
}

onMounted(() => {
  mounted = true;
  void adminApi
    .getTaxonomy()
    .then((res) => {
      if (!mounted) return;
      categories.value = res.categories;
      categoryTree.value = res.categoryTree;
    })
    .catch(() => null);
  void loadPosts();
});

onUnmounted(() => {
  mounted = false;
  if (searchTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(searchTimer);
  }
});

watch([statusFilter, urlQuery], () => {
  if (typeof window !== "undefined") {
    void loadPosts();
  }
});

const categoryOptions = computed(() => flattenCategoryTree(categoryTree.value));

const filteredPosts = computed(() => {
  const list = data.value?.posts ?? [];
  if (!categoryFilter.value) return list;
  const branch = collectCategoryBranchIds(categories.value, categoryFilter.value);
  return list.filter((post) => post.category && branch.has(post.category.id));
});

async function handleTogglePin(post: AdminPostSummary) {
  busy.value = true;
  try {
    await adminApi.savePostDraft(post.id, {
      pinned: !post.pinned,
      expectedVersion: post.version,
      expectedDraftVersion: post.draftVersion,
    });
    toast(t(locale.value, "saved"), "success");
    await loadPosts();
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
    } else {
      toast(t(locale.value, "errorGeneric"), "error");
    }
  } finally {
    busy.value = false;
  }
}

function openConfirm(
  kind: "withdraw" | "cancel_schedule" | "delete",
  post: AdminPostSummary,
  nextFocusId: string | null,
) {
  confirmFeedback.value = null;
  confirmReturnFocus.value = null;
  confirmState.value = { kind, post, nextFocusId };
}

function closeConfirm() {
  if (busy.value) return;
  confirmFeedback.value = null;
  confirmReturnFocus.value = null;
  confirmState.value = null;
}

function resolveNextFocusTarget(nextId: string | null): HTMLElement | null {
  if (nextId) {
    const link = document.querySelector<HTMLElement>(`[data-post-row="${nextId}"] a`);
    if (link) return link;
  }
  return document.getElementById("admin-new-article-link");
}

async function handleConfirmAction() {
  if (!confirmState.value) return;
  const { kind, post, nextFocusId } = confirmState.value;
  busy.value = true;
  confirmFeedback.value = null;
  try {
    if (kind === "withdraw" || kind === "cancel_schedule") {
      await adminApi.withdrawPost(post.id, {
        expectedVersion: post.version,
        expectedDraftVersion: post.draftVersion,
      });
      toast(t(locale.value, "editorWithdrawSuccess"), "info");
    } else {
      await adminApi.deletePost(post.id);
      toast(t(locale.value, "saved"), "success");
    }
    confirmReturnFocus.value = kind === "delete" ? resolveNextFocusTarget(nextFocusId) : null;
    confirmState.value = null;
    await loadPosts();
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      confirmReturnFocus.value = null;
      confirmState.value = null;
      loadState.value = "unauthorized";
    } else if (error instanceof AdminApiError && error.status === 409) {
      confirmReturnFocus.value = null;
      confirmState.value = null;
      toast(t(locale.value, "adminArticleChanged"), "error");
      await loadPosts();
    } else {
      confirmFeedback.value = {
        tone: "error",
        message: error instanceof AdminApiError ? error.message : t(locale.value, "errorGeneric"),
      };
    }
  } finally {
    busy.value = false;
  }
}

const counts = computed(
  () => data.value?.counts ?? { all: 0, published: 0, draft: 0, scheduled: 0, archived: 0 },
);
const hasActiveFilters = computed(
  () =>
    statusFilter.value !== "all" || Boolean(urlQuery.value.trim()) || Boolean(categoryFilter.value),
);

function postStatusMeta(post: AdminPostSummary): { label: string; tone?: FeedbackTone } {
  if (post.effectiveStatus === "scheduled") {
    return { label: t(locale.value, "adminStatusScheduled"), tone: "info" };
  }
  if (post.effectiveStatus === "archived") {
    return { label: t(locale.value, "adminStatusArchived") };
  }
  if (post.effectiveStatus === "published") {
    return post.hasUnpublishedChanges
      ? { label: t(locale.value, "adminStatusDirty"), tone: "warning" }
      : { label: t(locale.value, "adminStatusPublished"), tone: "success" };
  }
  return { label: t(locale.value, "adminStatusDraft") };
}

const statusOptions = computed<{ value: StatusFilter; label: string }[]>(() => [
  {
    value: "all",
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminStatusAll"),
      count: counts.value.all,
    }),
  },
  {
    value: "published",
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminStatusPublished"),
      count: counts.value.published,
    }),
  },
  {
    value: "draft",
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminStatusDraft"),
      count: counts.value.draft,
    }),
  },
  {
    value: "scheduled",
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminStatusScheduled"),
      count: counts.value.scheduled,
    }),
  },
  ...(counts.value.archived > 0 || statusFilter.value === "archived"
    ? [
        {
          value: "archived" as const,
          label: tf(locale.value, "adminStatusCount", {
            label: t(locale.value, "adminStatusArchived"),
            count: counts.value.archived,
          }),
        },
      ]
    : []),
]);

function postMetaLine(post: AdminPostSummary) {
  return [
    formatIsoDate(post.publishedAt ?? post.updatedAt),
    post.category?.name,
    post.pinned ? t(locale.value, "pinnedNote") : null,
    `/${post.slug}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function buildMenuItems(post: AdminPostSummary, index: number): ActionMenuEntry[] {
  const nextSurvivingId =
    filteredPosts.value[index + 1]?.id ?? filteredPosts.value[index - 1]?.id ?? null;

  return [
    {
      id: "pin",
      label: t(locale.value, post.pinned ? "unpin" : "pin"),
      icon: Pin,
      disabled: busy.value,
      onSelect: () => void handleTogglePin(post),
    },
    ...(post.effectiveStatus === "scheduled"
      ? [
          {
            id: "cancel-schedule",
            label: t(locale.value, "adminArticleCancelSchedule"),
            icon: CalendarX2,
            disabled: busy.value,
            onSelect: () => openConfirm("cancel_schedule", post, nextSurvivingId),
          },
        ]
      : post.effectiveStatus === "published"
        ? [
            {
              id: "withdraw",
              label: t(locale.value, "editorActionWithdraw"),
              icon: Undo2,
              disabled: busy.value,
              onSelect: () => openConfirm("withdraw", post, nextSurvivingId),
            },
          ]
        : []),
    { id: "sep-delete", type: "separator" },
    {
      id: "delete",
      label: t(locale.value, "delete"),
      icon: Trash2,
      tone: "error",
      disabled: busy.value,
      onSelect: () => openConfirm("delete", post, nextSurvivingId),
    },
  ];
}
</script>

<template>
  <section aria-labelledby="admin-articles-heading">
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <h1
        id="admin-articles-heading"
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
        {{ t(locale, "adminArticlesTitle") }}
      </h1>
      <NuxtLink
        id="admin-new-article-link"
        class="inline-flex items-center justify-center gap-[7px] min-h-[44px] md:min-h-[36px] px-3 py-1.5 rounded-[2px] border border-ink bg-ink text-paper text-[14px]/[1.55] font-sans font-ui-semibold tracking-[0.02em] no-underline transition-[transform,color,background-color,border-color] duration-160 ease-ink hover:bg-secondary hover:border-secondary hover:text-paper active:scale-[0.985]"
        to="/admin/posts/new"
      >
        <Icon :icon="Plus" :size="15" />
        {{ t(locale, "adminNewArticle") }}
      </NuxtLink>
    </div>

    <SessionNotice v-if="loadState === 'unauthorized'" />

    <template v-else>
      <div
        class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,212px)_minmax(0,200px)] items-start gap-3 sm:gap-x-4 sm:gap-y-3.5 lg:gap-4 pb-3 lg:pb-4 border-b border-hairline [&>:first-child]:sm:col-span-2 [&>:first-child]:lg:col-span-1"
      >
        <FilterTabs
          group-id="article-status"
          :label="t(locale, 'adminStatusFilterLabel')"
          :bordered="false"
          :model-value="statusFilter"
          :options="statusOptions"
          @update:model-value="(next) => updateSearch({ status: next })"
        />

        <Field
          v-model="searchInput"
          type="search"
          :label="t(locale, 'searchArticles')"
          html-for="admin-query"
          :placeholder="t(locale, 'adminSearchPlaceholder')"
        />

        <Field :label="t(locale, 'adminFilterCategory')" html-for="admin-category">
          <select
            id="admin-category"
            :value="categoryFilter"
            @change="updateSearch({ category: ($event.target as HTMLSelectElement).value })"
          >
            <option value="">{{ t(locale, "adminAllCategories") }}</option>
            <option v-for="cat in categoryOptions" :key="cat.id" :value="cat.id">
              {{ cat.label }}
            </option>
          </select>
        </Field>
      </div>

      <div v-if="loadState === 'error'" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadPosts">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>

      <ul v-else class="list-none m-0 p-0" aria-live="polite">
        <li v-if="loadState === 'loading' && !data" class="text-metadata py-4">
          {{ t(locale, "loading") }}
        </li>
        <li v-else-if="counts.all === 0 && !hasActiveFilters" class="text-metadata py-4">
          {{ t(locale, "adminArticlesEmptyDesk") }}
        </li>
        <li
          v-else-if="filteredPosts.length === 0"
          class="text-metadata py-4 grid gap-4 content-start"
        >
          <span>{{ t(locale, "adminArticlesNoMatches") }}</span>
          <div v-if="hasActiveFilters" class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              @click="
                searchInput = '';
                updateSearch({ status: 'all', q: '', category: '' });
              "
            >
              {{ t(locale, "adminClearFilters") }}
            </Button>
          </div>
        </li>
        <template v-else>
          <li
            v-for="(post, index) in filteredPosts"
            :key="post.id"
            class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-1.5 md:gap-x-6 md:gap-y-2 items-baseline border-b border-hairline py-3.5 transition-colors duration-180 ease-out"
            :data-post-row="post.id"
          >
            <div class="grid gap-[3px] content-start min-w-0 wrap-anywhere">
              <NuxtLink
                class="block font-serif font-reading-semibold text-[20px]/[1.5] text-ink no-underline hover:underline wrap-anywhere"
                :to="`/admin/posts/${encodeURIComponent(post.id)}`"
              >
                {{ post.title.trim() || t(locale, "untitled") }}
              </NuxtLink>
              <div
                class="flex flex-wrap items-center gap-2 min-w-0 text-[13px]/[1.65] font-sans text-metadata tabular-nums"
              >
                <span>{{ postMetaLine(post) }}</span>
                <SemanticStamp
                  v-if="
                    post.visibility !== 'public' ||
                    post.effectiveStatus === 'scheduled' ||
                    post.hasProtectionChanges
                  "
                >
                  {{
                    post.effectiveStatus === "scheduled"
                      ? `${t(locale, "scheduledProtection")} `
                      : ""
                  }}{{ t(locale, visibilityLabels[post.visibility]) }}
                </SemanticStamp>
                <SemanticStamp v-if="post.passwordProtected">
                  <Icon :icon="Lock" :size="13" />
                  {{ t(locale, "protectedPost") }}
                </SemanticStamp>
                <SemanticStamp v-if="post.hasProtectionChanges">
                  {{ t(locale, "draftProtection") }} ·
                  {{ t(locale, visibilityLabels[post.draftVisibility]) }}
                  <template v-if="post.draftPasswordProtected">
                    <Icon :icon="Lock" :size="13" />
                    {{ t(locale, "protectedPost") }}
                  </template>
                </SemanticStamp>
              </div>
              <div
                class="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[13px]/[1.65] font-sans text-metadata tabular-nums"
              >
                <span class="inline-flex items-center gap-[5px] whitespace-nowrap">
                  <Icon :icon="BookOpen" :size="13" />
                  {{ tf(locale, "viewsCount", { count: post.viewCount }) }}
                </span>
                <span class="inline-flex items-center gap-[5px] whitespace-nowrap">
                  <Icon :icon="Heart" :size="13" />
                  {{ tf(locale, "likesCount", { count: post.likeCount }) }}
                </span>
                <span class="inline-flex items-center gap-[5px] whitespace-nowrap">
                  <Icon :icon="MessageSquare" :size="13" />
                  {{ tf(locale, "commentsCount", { count: post.commentCount }) }}
                </span>
              </div>
            </div>

            <div
              class="grid gap-[3px] content-start min-w-0 text-[13px]/[1.65] font-sans font-ui-medium text-metadata tabular-nums"
            >
              <div
                class="inline-flex flex-wrap md:flex-nowrap items-center justify-start md:justify-end gap-1.5"
              >
                <SemanticStamp :tone="postStatusMeta(post).tone">
                  {{ postStatusMeta(post).label }}
                </SemanticStamp>
                <a
                  v-if="post.liveSlug"
                  class="inline-flex items-center justify-center gap-1.5 min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:text-ink hover:underline transition-colors duration-160 ease-ink"
                  :href="`/posts/${encodeURIComponent(post.liveSlug)}`"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon :icon="ExternalLink" :size="13" />
                  {{ t(locale, "adminArticleViewLive") }}
                </a>
                <ActionMenu
                  :label="t(locale, 'moreActions')"
                  :disabled="busy"
                  :items="buildMenuItems(post, index)"
                />
              </div>
            </div>
          </li>
        </template>
      </ul>
    </template>

    <ConfirmDialog
      :open="confirmState !== null"
      :title="
        confirmState?.kind === 'cancel_schedule'
          ? t(locale, 'adminArticleCancelSchedule')
          : confirmState?.kind === 'withdraw'
            ? t(locale, 'editorActionWithdraw')
            : t(locale, 'editorActionDelete')
      "
      :message="
        confirmState?.kind === 'cancel_schedule'
          ? t(locale, 'adminArticleCancelScheduleConfirm')
          : confirmState?.kind === 'withdraw'
            ? tf(locale, 'adminArticleWithdrawConfirm', {
                title: confirmState.post.title.trim() || t(locale, 'untitled'),
              })
            : tf(locale, 'editorDeleteConfirm', {
                title: confirmState?.post.title.trim() || t(locale, 'untitled'),
              })
      "
      :feedback="confirmFeedback"
      :destructive="confirmState?.kind === 'delete'"
      :busy="busy"
      :return-focus-to="confirmReturnFocus"
      @close="closeConfirm"
      @confirm="handleConfirmAction"
    />
  </section>
</template>
