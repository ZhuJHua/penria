<script setup lang="ts">
import { Image as ImageIcon, Plus, RefreshCw } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";
import type { PostVisibility } from "#shared/schema";
import {
  type AdminMediaItem,
  adminApi,
  type CategoryTreeNode,
  type MediaSummary,
  type TagRecord,
} from "~/utils/admin-api";
import EditorDialog from "./EditorDialog.vue";
import {
  ALLOWED_IMAGE_MIME,
  EDITOR_UI,
  flattenCategoryTree,
  generateShortIdSlug,
  getFieldDescribedBy,
  IMAGE_ACCEPT,
} from "./editor-helpers";

export interface PostSettingsValues {
  visibility: PostVisibility;
  passwordProtected: boolean;
  slug: string;
  excerpt: string;
  cover: MediaSummary | null;
  categoryId: string | null;
  tags: TagRecord[];
  publishAt: string;
  allowComments: boolean;
  pinned: boolean;
}

const props = withDefaults(
  defineProps<{
    open: boolean;
    locale: Locale;
    disabled?: boolean;
    reloadGen?: number;
    confirmProtection?: boolean;
    values: PostSettingsValues;
    categoryTree: CategoryTreeNode[];
    availableTags: TagRecord[];
    slugError: string | null;
  }>(),
  {
    disabled: false,
    reloadGen: 0,
    confirmProtection: false,
  },
);

const emit = defineEmits<{
  close: [];
  change: [patch: Partial<PostSettingsValues> & { accessPassword?: string | null }];
  tagCreated: [tag: TagRecord];
  confirmProtection: [];
  pickCoverFromLibrary: [];
}>();

const password = ref("");
const mediaItems = ref<AdminMediaItem[]>([]);
const coverBusy = ref(false);
const coverError = ref<string | null>(null);
const dragOver = ref(false);

const newTagName = ref("");
const tagBusy = ref(false);
const tagError = ref<string | null>(null);
const slugInputRef = ref<HTMLInputElement | null>(null);

const categoryOptions = computed(() => flattenCategoryTree(props.categoryTree));
const selectedTagIds = computed(() => new Set(props.values.tags.map((item) => item.id)));

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      password.value = "";
      return;
    }
    const capturedGen = props.reloadGen;
    adminApi
      .listMedia()
      .then((res) => {
        if (props.reloadGen !== capturedGen) return;
        mediaItems.value = res.media.filter((item) => item.mimeType.startsWith("image/"));
      })
      .catch(() => null);
  },
);

watch(
  () => props.reloadGen,
  (gen) => {
    if (gen === 0) return;
    coverBusy.value = false;
    coverError.value = null;
    tagBusy.value = false;
    tagError.value = null;
  },
);

async function uploadCoverFile(file: File | undefined) {
  if (props.disabled || !file) return;
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    coverError.value = t(props.locale, "errorGeneric");
    return;
  }
  const capturedGen = props.reloadGen;
  coverBusy.value = true;
  coverError.value = null;
  try {
    const uploaded = await adminApi.uploadMedia(file);
    if (props.reloadGen !== capturedGen) return;
    mediaItems.value = [uploaded, ...mediaItems.value.filter((m) => m.id !== uploaded.id)];
    emit("change", {
      cover: {
        id: uploaded.id,
        url: uploaded.url,
        originalName: uploaded.originalName,
        mimeType: uploaded.mimeType,
        width: uploaded.width,
        height: uploaded.height,
      },
    });
  } catch {
    if (props.reloadGen !== capturedGen) return;
    coverError.value = t(props.locale, "errorGeneric");
  } finally {
    if (props.reloadGen === capturedGen) coverBusy.value = false;
  }
}

function toggleTag(tag: TagRecord) {
  if (props.disabled) return;
  if (selectedTagIds.value.has(tag.id)) {
    emit("change", { tags: props.values.tags.filter((item) => item.id !== tag.id) });
  } else {
    emit("change", { tags: [...props.values.tags, tag] });
  }
}

async function handleCreateInlineTag() {
  const clean = newTagName.value.trim().normalize("NFC");
  if (props.disabled || !clean || tagBusy.value) return;
  const existing = props.availableTags.find(
    (item) => item.name.toLocaleLowerCase() === clean.toLocaleLowerCase(),
  );
  if (existing) {
    if (!selectedTagIds.value.has(existing.id)) {
      emit("change", { tags: [...props.values.tags, existing] });
    }
    newTagName.value = "";
    tagError.value = null;
    return;
  }

  const capturedGen = props.reloadGen;
  tagBusy.value = true;
  tagError.value = null;
  try {
    const { tag } = await adminApi.createTag({ name: clean });
    emit("tagCreated", tag);
    if (props.reloadGen !== capturedGen) return;
    emit("change", { tags: [...props.values.tags, tag] });
    newTagName.value = "";
  } catch {
    if (props.reloadGen !== capturedGen) return;
    tagError.value = t(props.locale, "adminTagExistsError");
  } finally {
    if (props.reloadGen === capturedGen) tagBusy.value = false;
  }
}

function onVisibilityChange(event: Event) {
  const visibility = (event.target as HTMLSelectElement).value as PostVisibility;
  if (visibility === "private") {
    password.value = "";
    emit("change", { visibility, passwordProtected: false, accessPassword: null });
  } else {
    emit("change", { visibility });
  }
}

function onCoverSelect(event: Event) {
  const selectedId = (event.target as HTMLSelectElement).value;
  if (!selectedId) {
    emit("change", { cover: null });
    return;
  }
  const found = mediaItems.value.find((item) => item.id === selectedId);
  if (found) {
    emit("change", {
      cover: {
        id: found.id,
        url: found.url,
        originalName: found.originalName,
        mimeType: found.mimeType,
        width: found.width,
        height: found.height,
      },
    });
  }
}

function onCoverFileInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  void uploadCoverFile(file);
}

function focusSlug() {
  slugInputRef.value?.focus();
}

defineExpose({ focusSlug });
</script>

<template>
  <EditorDialog
    :open="open"
    :title="t(locale, 'editorMetaTitle')"
    :locale="locale"
    variant="drawer"
    :initial-focus-selector="confirmProtection ? '#edit-visibility' : '#edit-category'"
    @close="emit('close')"
  >
    <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-8 content-start" :disabled="disabled">
      <!-- Protection section rendered at top when confirming a conflict -->
      <fieldset v-if="confirmProtection" class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "visibility") }}
        </legend>
        <p :class="EDITOR_UI.feedbackError" role="alert" data-tone="error">
          {{ t(locale, "protectionConflict") }}
        </p>
        <select
          id="edit-visibility"
          :class="EDITOR_UI.input"
          :aria-label="t(locale, 'visibility')"
          :value="values.visibility"
          @change="onVisibilityChange"
        >
          <option value="public">{{ t(locale, "visibilityPublic") }}</option>
          <option value="unlisted">{{ t(locale, "visibilityUnlisted") }}</option>
          <option value="private">{{ t(locale, "visibilityPrivate") }}</option>
        </select>
        <fieldset
          class="border-0 m-0 p-0 min-w-0 grid gap-1.5 content-start"
          :disabled="values.visibility === 'private'"
        >
          <label :class="EDITOR_UI.fieldLabel" for="new-access-conflict">{{
            t(locale, "protectedPost")
          }}</label>
          <input
            id="new-access-conflict"
            v-model="password"
            :class="EDITOR_UI.input"
            autocomplete="new-password"
            type="password"
            maxlength="128"
          >
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              :class="EDITOR_UI.button"
              :disabled="!password.trim()"
              @click="
                emit('change', { accessPassword: password.trim(), passwordProtected: true });
                password = '';
              "
            >
              {{ t(locale, values.passwordProtected ? "replaceAccess" : "setAccess") }}
            </button>
            <button
              v-if="values.passwordProtected"
              type="button"
              :class="EDITOR_UI.quiet"
              @click="
                emit('change', { accessPassword: null, passwordProtected: false });
                password = '';
              "
            >
              {{ t(locale, "removeAccess") }}
            </button>
          </div>
        </fieldset>
        <p :class="EDITOR_UI.meta">{{ t(locale, "accessHint") }}</p>
        <button
          type="button"
          :class="EDITOR_UI.buttonPrimary"
          :disabled="Boolean(password)"
          @click="emit('confirmProtection')"
        >
          {{ t(locale, "confirmProtection") }}
        </button>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupTaxonomy") }}
        </legend>

        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="edit-category">{{
            t(locale, "editorMetaCategory")
          }}</label>
          <select
            id="edit-category"
            :class="EDITOR_UI.input"
            :value="values.categoryId ?? ''"
            @change="
              emit('change', { categoryId: ($event.target as HTMLSelectElement).value || null })
            "
          >
            <option value="">{{ t(locale, "uncategorized") }}</option>
            <option v-for="cat in categoryOptions" :key="cat.id" :value="cat.id">
              {{ cat.label }}
            </option>
          </select>
        </div>

        <fieldset class="px-3 py-2.5 border border-hairline m-0 min-w-0">
          <legend :class="[EDITOR_UI.fieldLabel, 'px-1']">
            {{ t(locale, "editorMetaTags") }}
          </legend>
          <div class="flex flex-wrap items-center gap-2">
            <label
              v-for="tag in availableTags"
              :key="tag.id"
              :class="[EDITOR_UI.checkline, 'min-h-[30px] pe-2 [overflow-wrap:anywhere]']"
            >
              <input
                type="checkbox"
                :class="EDITOR_UI.checkbox"
                :checked="selectedTagIds.has(tag.id)"
                @change="toggleTag(tag)"
              >
              <span>{{ tag.name }}</span>
            </label>
          </div>
          <div :class="[EDITOR_UI.fieldLine, 'mt-2.5']">
            <input
              v-model="newTagName"
              type="text"
              :class="[EDITOR_UI.input, 'flex-[1_1_120px] md:flex-1']"
              maxlength="64"
              :placeholder="t(locale, 'adminNewTag')"
              @input="tagError = null"
              @keydown.enter.prevent="!$event.isComposing && void handleCreateInlineTag()"
            >
            <button
              type="button"
              :class="[EDITOR_UI.button, 'shrink-0']"
              :disabled="tagBusy || !newTagName.trim()"
              @click="void handleCreateInlineTag()"
            >
              <Plus :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
              {{ t(locale, "add") }}
            </button>
          </div>
          <p
            v-if="tagError"
            :class="[EDITOR_UI.feedbackError, 'mt-2']"
            data-tone="error"
            role="alert"
          >
            {{ tagError }}
          </p>
        </fieldset>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupAppearance") }}
        </legend>

        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="edit-slug">{{
            t(locale, "editorMetaSlug")
          }}</label>
          <div :class="EDITOR_UI.fieldLine">
            <input
              id="edit-slug"
              ref="slugInputRef"
              :class="[EDITOR_UI.input, 'font-mono flex-[1_1_120px] md:flex-1']"
              maxlength="120"
              spellcheck="false"
              autocomplete="off"
              :value="values.slug"
              :aria-invalid="slugError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('edit-slug', { hint: true, error: Boolean(slugError) })
              "
              @input="
                emit('change', { slug: ($event.target as HTMLInputElement).value.toLowerCase() })
              "
            >
            <button
              type="button"
              :class="[EDITOR_UI.button, 'shrink-0']"
              @click="emit('change', { slug: generateShortIdSlug() })"
            >
              <RefreshCw :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
              {{ t(locale, "editorMetaRandomSlug") }}
            </button>
          </div>
          <p id="edit-slug-hint" :class="EDITOR_UI.meta">
            /posts/{{ values.slug.trim() || "auto" }} · {{ t(locale, "editorMetaSlugHint") }}
          </p>
          <p
            v-if="slugError"
            id="edit-slug-error"
            :class="EDITOR_UI.feedbackError"
            data-tone="error"
            role="alert"
          >
            {{ slugError }}
          </p>
        </div>

        <div :class="EDITOR_UI.field">
          <label :class="EDITOR_UI.fieldLabel" for="edit-excerpt">{{
            t(locale, "editorMetaExcerpt")
          }}</label>
          <textarea
            id="edit-excerpt"
            :class="EDITOR_UI.textarea"
            rows="3"
            maxlength="500"
            :value="values.excerpt"
            @input="emit('change', { excerpt: ($event.target as HTMLTextAreaElement).value })"
          />
        </div>

        <section
          :aria-label="t(locale, 'editorMetaCover')"
          class="grid gap-4 content-start px-3 py-2.5 border border-dashed border-secondary data-[over]:bg-inset"
          :data-over="dragOver ? '' : undefined"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="
            dragOver = false;
            void uploadCoverFile($event.dataTransfer?.files?.[0]);
          "
        >
          <div :class="EDITOR_UI.field">
            <label :class="EDITOR_UI.fieldLabel" for="edit-cover-select">{{
              t(locale, "editorMetaCover")
            }}</label>
            <div :class="EDITOR_UI.fieldLine">
              <select
                id="edit-cover-select"
                :class="[EDITOR_UI.input, 'flex-[1_1_120px] md:flex-1']"
                :value="values.cover?.id ?? ''"
                @change="onCoverSelect"
              >
                <option value="">{{ t(locale, "editorMetaCoverChoose") }}</option>
                <option v-for="item in mediaItems" :key="item.id" :value="item.id">
                  {{ item.originalName }}
                </option>
              </select>
              <button
                type="button"
                :class="[EDITOR_UI.button, 'shrink-0']"
                @click="emit('pickCoverFromLibrary')"
              >
                <ImageIcon :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                {{ t(locale, "navMedia") }}
              </button>
            </div>
          </div>

          <div :class="EDITOR_UI.field">
            <label :class="EDITOR_UI.fieldLabel" for="edit-cover-file">{{
              t(locale, "editorMetaCoverUpload")
            }}</label>
            <input
              id="edit-cover-file"
              type="file"
              :class="EDITOR_UI.input"
              :accept="IMAGE_ACCEPT"
              :disabled="coverBusy"
              @change="onCoverFileInput"
            >
          </div>

          <div v-if="values.cover">
            <img
              :src="values.cover.url"
              :alt="values.cover.originalName"
              class="block w-auto max-w-full max-h-[140px] object-contain my-1.5"
            >
            <div class="flex flex-wrap items-center gap-2">
              <span :class="EDITOR_UI.meta">{{ values.cover.originalName }}</span>
              <button
                type="button"
                :class="EDITOR_UI.quiet"
                @click="emit('change', { cover: null })"
              >
                {{ t(locale, "remove") }}
              </button>
            </div>
          </div>

          <p v-if="coverError" :class="EDITOR_UI.feedbackError" data-tone="error" role="alert">
            {{ coverError }}
          </p>
        </section>
      </fieldset>

      <!-- Protection section in default position when not confirming a conflict -->
      <fieldset v-if="!confirmProtection" class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "visibility") }}
        </legend>
        <select
          id="edit-visibility"
          :class="EDITOR_UI.input"
          :aria-label="t(locale, 'visibility')"
          :value="values.visibility"
          @change="onVisibilityChange"
        >
          <option value="public">{{ t(locale, "visibilityPublic") }}</option>
          <option value="unlisted">{{ t(locale, "visibilityUnlisted") }}</option>
          <option value="private">{{ t(locale, "visibilityPrivate") }}</option>
        </select>
        <fieldset
          class="border-0 m-0 p-0 min-w-0 grid gap-1.5 content-start"
          :disabled="values.visibility === 'private'"
        >
          <label :class="EDITOR_UI.fieldLabel" for="new-access">{{
            t(locale, "protectedPost")
          }}</label>
          <input
            id="new-access"
            v-model="password"
            :class="EDITOR_UI.input"
            autocomplete="new-password"
            type="password"
            maxlength="128"
          >
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              :class="EDITOR_UI.button"
              :disabled="!password.trim()"
              @click="
                emit('change', { accessPassword: password.trim(), passwordProtected: true });
                password = '';
              "
            >
              {{ t(locale, values.passwordProtected ? "replaceAccess" : "setAccess") }}
            </button>
            <button
              v-if="values.passwordProtected"
              type="button"
              :class="EDITOR_UI.quiet"
              @click="
                emit('change', { accessPassword: null, passwordProtected: false });
                password = '';
              "
            >
              {{ t(locale, "removeAccess") }}
            </button>
          </div>
        </fieldset>
        <p :class="EDITOR_UI.meta">{{ t(locale, "accessHint") }}</p>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupDiscussion") }}
        </legend>
        <label :class="EDITOR_UI.checkline" for="edit-comments">
          <input
            id="edit-comments"
            type="checkbox"
            :class="EDITOR_UI.checkbox"
            :checked="values.allowComments"
            @change="emit('change', { allowComments: ($event.target as HTMLInputElement).checked })"
          >
          <span>{{ t(locale, "editorMetaAllowComments") }}</span>
        </label>
        <label :class="EDITOR_UI.checkline" for="edit-pin">
          <input
            id="edit-pin"
            type="checkbox"
            :class="EDITOR_UI.checkbox"
            :checked="values.pinned"
            @change="emit('change', { pinned: ($event.target as HTMLInputElement).checked })"
          >
          <span>{{ t(locale, "editorMetaPin") }}</span>
        </label>
      </fieldset>

      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
      >
        <span :class="EDITOR_UI.meta">{{ t(locale, "editorMetaAutoSavedHint") }}</span>
        <button type="button" :class="EDITOR_UI.buttonPrimary" @click="emit('close')">
          {{ t(locale, "editorMetaDone") }}
        </button>
      </div>
    </fieldset>
  </EditorDialog>
</template>
