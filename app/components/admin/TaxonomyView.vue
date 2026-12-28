<script setup lang="ts">
import { Pencil, Plus, RefreshCw, Trash2 } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import type {
  CategorySummary,
  CategoryTreeNode,
  CategoryWithCount,
  TagSummary,
  TagWithCount,
} from "#shared/contracts";
import { t, tf } from "#shared/i18n/admin";
import {
  Button,
  ConfirmDialog,
  Dialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  FieldError,
  FieldLine,
  FilterTabs,
  getFieldDescribedBy,
  Icon,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { isValidTaxonomySlug } from "~/utils/validation";
import CategoryBranch from "./CategoryBranch.vue";
import { collectCategoryBranchIds, flattenCategoryTree, getCategorySubtreeHeight } from "./format";
import SessionNotice from "./SessionNotice.vue";

type TaxonomyTab = "categories" | "tags";

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const tab = ref<TaxonomyTab>("categories");
const categories = ref<CategoryWithCount[]>([]);
const categoryTree = ref<CategoryTreeNode[]>([]);
const tags = ref<TagWithCount[]>([]);
const loadState = ref<"loading" | "ready" | "error" | "unauthorized">("loading");
const busy = ref(false);
const collapsedIds = ref<Set<string>>(new Set());

const catDialogOpen = ref(false);
const editingCat = ref<CategorySummary | null>(null);
const catName = ref("");
const catSlug = ref("");
const catParentId = ref("");
const catDesc = ref("");
const catError = ref<string | null>(null);
const deleteCatTarget = ref<{
  cat: CategorySummary;
  nextFocusId: string | null;
} | null>(null);
const deleteCatFeedback = ref<DialogFeedback | null>(null);

const newTagName = ref("");
const newTagError = ref<string | null>(null);
const editingTag = ref<TagSummary | null>(null);
const tagEditName = ref("");
const tagEditSlug = ref("");
const tagEditError = ref<string | null>(null);
const deleteTagTarget = ref<{
  tag: TagSummary;
  nextFocusId: string | null;
} | null>(null);
const deleteTagFeedback = ref<DialogFeedback | null>(null);

const newTagInputRef = ref<HTMLInputElement | null>(null);
let mounted = true;

function focusPostDelete(kind: "category" | "tag", nextFocusId: string | null) {
  if (kind === "category") {
    const target =
      (nextFocusId
        ? document.querySelector<HTMLElement>(
            `[data-category-row="${nextFocusId}"] button:not(:disabled)`,
          )
        : null) ?? document.getElementById("taxonomy-new-category-btn");
    target?.focus({ preventScroll: true });
    return;
  }
  const target =
    (nextFocusId
      ? document.querySelector<HTMLElement>(`[data-tag-row="${nextFocusId}"] button:not(:disabled)`)
      : null) ?? newTagInputRef.value;
  target?.focus({ preventScroll: true });
}

async function loadTaxonomy() {
  if (loadState.value !== "ready") loadState.value = "loading";
  try {
    const res = await adminApi.getTaxonomy();
    if (!mounted) return;
    categories.value = res.categories;
    categoryTree.value = res.categoryTree;
    tags.value = res.tags;
    loadState.value = "ready";
  } catch (error) {
    if (!mounted) return;
    if (error instanceof AdminApiError && error.status === 401) {
      loadState.value = "unauthorized";
      return;
    }
    loadState.value = "error";
  }
}

onMounted(() => {
  mounted = true;
  void loadTaxonomy();
});

onUnmounted(() => {
  mounted = false;
});

// Valid parent choices preventing self-reference, descendant cycles, and depth > 3.
const validParentChoices = computed(() => {
  const all = flattenCategoryTree(categoryTree.value);
  if (!editingCat.value) {
    return all.filter((opt) => opt.depth < 2);
  }
  const excluded = collectCategoryBranchIds(categories.value, editingCat.value.id);
  const subtreeHeight = getCategorySubtreeHeight(categories.value, editingCat.value.id);
  return all.filter((opt) => !excluded.has(opt.id) && opt.depth + 1 + subtreeHeight <= 2);
});

const flatCategoryIds = computed(() =>
  flattenCategoryTree(categoryTree.value).map((item) => item.id),
);

const tabOptions = computed(() => [
  {
    value: "categories" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminCategoriesTab"),
      count: categories.value.length,
    }),
  },
  {
    value: "tags" as const,
    label: tf(locale.value, "adminStatusCount", {
      label: t(locale.value, "adminTagsTab"),
      count: tags.value.length,
    }),
  },
]);

function openCategoryDialog(category: CategorySummary | null, presetParentId = "") {
  editingCat.value = category;
  catName.value = category?.name ?? "";
  catSlug.value = category?.slug ?? "";
  catParentId.value = category ? (category.parentId ?? "") : presetParentId;
  catDesc.value = category?.description ?? "";
  catError.value = null;
  catDialogOpen.value = true;
}

function toggleBranch(id: string) {
  const next = new Set(collapsedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsedIds.value = next;
}

function handleAddSubcategory(parentId: string) {
  if (collapsedIds.value.has(parentId)) {
    const next = new Set(collapsedIds.value);
    next.delete(parentId);
    collapsedIds.value = next;
  }
  openCategoryDialog(null, parentId);
}

async function handleSaveCategory() {
  const cleanName = catName.value.trim();
  const cleanSlug = catSlug.value.trim().toLowerCase();
  if (!cleanName) {
    catError.value = t(locale.value, "adminCategoryRequiredError");
    return;
  }
  if (cleanSlug && !isValidTaxonomySlug(cleanSlug)) {
    catError.value = t(locale.value, "editorMetaSlugHint");
    return;
  }

  busy.value = true;
  catError.value = null;
  try {
    if (editingCat.value) {
      await adminApi.updateCategory(editingCat.value.id, {
        name: cleanName,
        ...(cleanSlug && cleanSlug !== editingCat.value.slug ? { slug: cleanSlug } : {}),
        parentId: catParentId.value || null,
        description: catDesc.value.trim(),
      });
    } else {
      await adminApi.createCategory({
        name: cleanName,
        ...(cleanSlug ? { slug: cleanSlug } : {}),
        parentId: catParentId.value || null,
        description: catDesc.value.trim(),
      });
    }
    catDialogOpen.value = false;
    toast(t(locale.value, "saved"), "success");
    await loadTaxonomy();
  } catch (error) {
    if (error instanceof AdminApiError) {
      if (error.status === 401) {
        catDialogOpen.value = false;
        loadState.value = "unauthorized";
        return;
      }
      if (error.code === "category_cycle")
        catError.value = t(locale.value, "adminCategoryCycleError");
      else if (error.code === "category_max_depth")
        catError.value = t(locale.value, "adminCategoryDepthError");
      else if (error.code === "category_exists")
        catError.value = t(locale.value, "adminCategoryExistsError");
      else catError.value = error.message;
    } else {
      catError.value = t(locale.value, "errorGeneric");
    }
  } finally {
    busy.value = false;
  }
}

function openDeleteCategory(payload: { cat: CategorySummary; nextFocusId: string | null }) {
  deleteCatFeedback.value = null;
  deleteCatTarget.value = payload;
}

function closeDeleteCategory() {
  if (busy.value) return;
  deleteCatFeedback.value = null;
  deleteCatTarget.value = null;
}

async function handleConfirmDeleteCategory() {
  if (!deleteCatTarget.value) return;
  const { cat, nextFocusId } = deleteCatTarget.value;
  busy.value = true;
  deleteCatFeedback.value = null;
  let deleted = false;
  try {
    await adminApi.deleteCategory(cat.id);
    deleteCatTarget.value = null;
    toast(t(locale.value, "saved"), "success");
    await loadTaxonomy();
    deleted = true;
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      deleteCatTarget.value = null;
      loadState.value = "unauthorized";
    } else {
      deleteCatFeedback.value = {
        tone: "error",
        message: error instanceof AdminApiError ? error.message : t(locale.value, "errorGeneric"),
      };
    }
  } finally {
    busy.value = false;
  }
  if (deleted && mounted && loadState.value === "ready") {
    await nextTick();
    focusPostDelete("category", nextFocusId);
  }
}

async function handleCreateTag() {
  const cleanName = newTagName.value.trim();
  if (!cleanName) {
    newTagError.value = t(locale.value, "adminTagNameRequired");
    newTagInputRef.value?.focus();
    return;
  }
  busy.value = true;
  newTagError.value = null;
  try {
    await adminApi.createTag({ name: cleanName });
    newTagName.value = "";
    toast(t(locale.value, "saved"), "success");
    await loadTaxonomy();
  } catch (error) {
    if (error instanceof AdminApiError) {
      if (error.status === 401) {
        loadState.value = "unauthorized";
        return;
      }
      if (error.code === "tag_exists") {
        newTagError.value = t(locale.value, "adminTagExistsError");
        return;
      }
    }
    newTagError.value = t(locale.value, "errorGeneric");
  } finally {
    busy.value = false;
  }
}

function openTagDialog(tag: TagSummary) {
  editingTag.value = tag;
  tagEditName.value = tag.name;
  tagEditSlug.value = tag.slug;
  tagEditError.value = null;
}

async function handleSaveTag() {
  if (!editingTag.value) return;
  const cleanName = tagEditName.value.trim();
  const cleanSlug = tagEditSlug.value.trim().toLowerCase();
  if (!cleanName) {
    tagEditError.value = t(locale.value, "adminTagNameRequired");
    return;
  }
  if (cleanSlug && !isValidTaxonomySlug(cleanSlug)) {
    tagEditError.value = t(locale.value, "editorMetaSlugHint");
    return;
  }

  busy.value = true;
  tagEditError.value = null;
  try {
    await adminApi.updateTag(editingTag.value.id, {
      name: cleanName,
      ...(cleanSlug && cleanSlug !== editingTag.value.slug ? { slug: cleanSlug } : {}),
    });
    editingTag.value = null;
    toast(t(locale.value, "saved"), "success");
    await loadTaxonomy();
  } catch (error) {
    if (error instanceof AdminApiError) {
      if (error.status === 401) {
        editingTag.value = null;
        loadState.value = "unauthorized";
        return;
      }
      if (error.code === "tag_exists") {
        tagEditError.value = t(locale.value, "adminTagExistsError");
        return;
      }
    }
    tagEditError.value = t(locale.value, "errorGeneric");
  } finally {
    busy.value = false;
  }
}

function openDeleteTag(tag: TagSummary, idx: number) {
  deleteTagFeedback.value = null;
  deleteTagTarget.value = {
    tag,
    nextFocusId: tags.value[idx + 1]?.id ?? tags.value[idx - 1]?.id ?? null,
  };
}

function closeDeleteTag() {
  if (busy.value) return;
  deleteTagFeedback.value = null;
  deleteTagTarget.value = null;
}

async function handleConfirmDeleteTag() {
  if (!deleteTagTarget.value) return;
  const { tag, nextFocusId } = deleteTagTarget.value;
  busy.value = true;
  deleteTagFeedback.value = null;
  let deleted = false;
  try {
    await adminApi.deleteTag(tag.id);
    deleteTagTarget.value = null;
    toast(t(locale.value, "saved"), "success");
    await loadTaxonomy();
    deleted = true;
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 401) {
      deleteTagTarget.value = null;
      loadState.value = "unauthorized";
    } else {
      deleteTagFeedback.value = {
        tone: "error",
        message: error instanceof AdminApiError ? error.message : t(locale.value, "errorGeneric"),
      };
    }
  } finally {
    busy.value = false;
  }
  if (deleted && mounted && loadState.value === "ready") {
    await nextTick();
    focusPostDelete("tag", nextFocusId);
  }
}
</script>

<template>
  <section aria-labelledby="taxonomy-heading">
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <h1
        id="taxonomy-heading"
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
        {{ t(locale, "adminTaxonomyTitle") }}
      </h1>
      <Button
        v-if="tab === 'categories' && loadState !== 'unauthorized'"
        id="taxonomy-new-category-btn"
        variant="primary"
        @click="openCategoryDialog(null)"
      >
        <Icon :icon="Plus" :size="15" />
        {{ t(locale, "adminNewCategory") }}
      </Button>
    </div>

    <SessionNotice v-if="loadState === 'unauthorized'" />

    <template v-else>
      <FilterTabs
        group-id="taxonomy-kind"
        :label="t(locale, 'adminTaxonomyTitle')"
        v-model="tab"
        :options="tabOptions"
      />

      <div v-if="loadState === 'error'" class="grid gap-4 content-start py-5">
        <FeedbackNote tone="error">{{ t(locale, "loadFailed") }}</FeedbackNote>
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button @click="loadTaxonomy">
            <Icon :icon="RefreshCw" :size="14" />
            {{ t(locale, "retry") }}
          </Button>
        </div>
      </div>

      <p v-else-if="loadState === 'loading'" class="text-metadata py-5">
        {{ t(locale, "loading") }}
      </p>

      <template v-else-if="tab === 'categories'">
        <CategoryBranch
          v-if="categoryTree.length > 0"
          :nodes="categoryTree"
          :collapsed-ids="collapsedIds"
          :flat-category-ids="flatCategoryIds"
          :busy="busy"
          is-root
          @toggle="toggleBranch"
          @edit="openCategoryDialog($event)"
          @add-sub="handleAddSubcategory"
          @delete="openDeleteCategory"
        />
        <p v-else class="text-metadata py-5">{{ t(locale, "adminCategoryEmpty") }}</p>
      </template>

      <template v-else>
        <form class="py-3.5 max-w-[560px]" novalidate @submit.prevent="handleCreateTag">
          <Field :label="t(locale, 'adminNewTag')" html-for="new-tag-name" :error="newTagError">
            <FieldLine>
              <input
                id="new-tag-name"
                ref="newTagInputRef"
                v-model="newTagName"
                maxlength="64"
                required
                :aria-invalid="newTagError ? 'true' : undefined"
                :aria-describedby="
                  getFieldDescribedBy('new-tag-name', { error: Boolean(newTagError) })
                "
                @input="newTagError && (newTagError = null)"
              >
              <Button class="min-h-[42px]" type="submit" :disabled="busy || !newTagName.trim()">
                <Icon :icon="Plus" :size="15" />
                {{ t(locale, "add") }}
              </Button>
            </FieldLine>
          </Field>
        </form>

        <ul class="list-none m-0 p-0 border-t border-hairline">
          <li v-if="tags.length === 0" class="text-metadata py-4">
            {{ t(locale, "adminTagEmpty") }}
          </li>
          <li
            v-for="(tag, idx) in tags"
            v-else
            :key="tag.id"
            class="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-1.5 md:gap-x-6 md:gap-y-2 items-baseline border-b border-hairline py-3.5 transition-colors duration-180 ease-out"
            :data-tag-row="tag.id"
          >
            <div class="grid gap-[3px] content-start min-w-0 wrap-anywhere">
              <span class="font-ui-semibold text-ink">{{ tag.name }}</span>
              <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                <span class="font-mono">/{{ tag.slug }}</span> ·
                {{ tf(locale, "articleCount", { count: tag.postCount ?? 0 }) }}
              </span>
            </div>
            <div class="inline-flex flex-wrap items-center justify-start md:justify-end gap-1.5">
              <Button variant="quiet" :disabled="busy" @click="openTagDialog(tag)">
                <Icon :icon="Pencil" :size="14" />
                {{ t(locale, "edit") }}
              </Button>
              <Button
                variant="icon"
                tone="error"
                :disabled="busy"
                :aria-label="t(locale, 'delete')"
                :title="t(locale, 'delete')"
                @click="openDeleteTag(tag, idx)"
              >
                <Icon :icon="Trash2" :size="15" />
              </Button>
            </div>
          </li>
        </ul>
      </template>
    </template>

    <Dialog
      :open="catDialogOpen"
      :dismissible="!busy"
      :title="t(locale, editingCat ? 'adminEditCategory' : 'adminNewCategory')"
      initial-focus-selector="#cat-name"
      @close="!busy && (catDialogOpen = false)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleSaveCategory">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field :label="t(locale, 'adminCategoryName')" html-for="cat-name" required>
            <input
              id="cat-name"
              v-model="catName"
              maxlength="64"
              required
              :disabled="busy"
              @input="catError && (catError = null)"
            >
          </Field>

          <Field :label="t(locale, 'adminCategorySlug')" html-for="cat-slug">
            <input
              id="cat-slug"
              class="font-mono"
              maxlength="120"
              :spellcheck="false"
              :disabled="busy"
              :value="catSlug"
              @input="
                catSlug = ($event.target as HTMLInputElement).value.toLowerCase();
                catError && (catError = null);
              "
            >
          </Field>

          <Field
            :label="t(locale, 'adminCategoryParent')"
            html-for="cat-parent"
            :hint="t(locale, 'adminCategoryMaxDepthHint')"
            span-all
          >
            <select
              id="cat-parent"
              v-model="catParentId"
              :disabled="busy"
              :aria-describedby="getFieldDescribedBy('cat-parent', { hint: true })"
              @change="catError && (catError = null)"
            >
              <option value="">{{ t(locale, "adminCategoryTopLevel") }}</option>
              <option v-for="choice in validParentChoices" :key="choice.id" :value="choice.id">
                {{ choice.pathLabel }}
              </option>
            </select>
          </Field>

          <Field :label="t(locale, 'adminCategoryDescription')" html-for="cat-desc" span-all>
            <textarea id="cat-desc" v-model="catDesc" rows="3" maxlength="300" :disabled="busy" />
          </Field>
        </div>

        <FieldError :message="catError" />

        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="busy">
            {{ busy ? t(locale, "saving") : t(locale, "adminCategorySave") }}
          </Button>
          <Button :disabled="busy" @click="catDialogOpen = false">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <Dialog
      :open="editingTag !== null"
      :dismissible="!busy"
      :title="t(locale, 'adminEditTag')"
      initial-focus-selector="#tag-edit-name"
      @close="!busy && (editingTag = null)"
    >
      <form class="grid gap-4 content-start" novalidate @submit.prevent="handleSaveTag">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field :label="t(locale, 'adminCategoryName')" html-for="tag-edit-name" required>
            <input
              id="tag-edit-name"
              v-model="tagEditName"
              maxlength="64"
              required
              :disabled="busy"
              @input="tagEditError && (tagEditError = null)"
            >
          </Field>
          <Field :label="t(locale, 'adminCategorySlug')" html-for="tag-edit-slug">
            <input
              id="tag-edit-slug"
              class="font-mono"
              maxlength="120"
              :spellcheck="false"
              :disabled="busy"
              :value="tagEditSlug"
              @input="
                tagEditSlug = ($event.target as HTMLInputElement).value.toLowerCase();
                tagEditError && (tagEditError = null);
              "
            >
          </Field>
        </div>
        <FieldError :message="tagEditError" />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button type="submit" variant="primary" :disabled="busy">
            {{ busy ? t(locale, "saving") : t(locale, "save") }}
          </Button>
          <Button :disabled="busy" @click="editingTag = null">
            {{ t(locale, "cancel") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <ConfirmDialog
      :open="deleteCatTarget !== null"
      :title="t(locale, 'adminDeleteCategory')"
      :message="tf(locale, 'adminDeleteCategoryConfirm', { name: deleteCatTarget?.cat.name ?? '' })"
      :feedback="deleteCatFeedback"
      destructive
      :busy="busy"
      @close="closeDeleteCategory"
      @confirm="handleConfirmDeleteCategory"
    />

    <ConfirmDialog
      :open="deleteTagTarget !== null"
      :title="t(locale, 'adminDeleteTag')"
      :message="tf(locale, 'adminDeleteTagConfirm', { name: deleteTagTarget?.tag.name ?? '' })"
      :feedback="deleteTagFeedback"
      destructive
      :busy="busy"
      @close="closeDeleteTag"
      @confirm="handleConfirmDeleteTag"
    />
  </section>
</template>
