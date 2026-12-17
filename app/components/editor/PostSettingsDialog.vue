<script setup lang="ts">
import { Image as ImageIcon, Plus, RefreshCw, Upload } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import type { AdminMediaItem, CategoryTreeNode, MediaSummary, TagSummary } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n";
import type { PostVisibility } from "#shared/schema";
import {
  Button,
  Checkline,
  Dialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  FieldLine,
  getFieldDescribedBy,
} from "~/components/ui";
import { adminApi } from "~/utils/admin-api";
import {
  ALLOWED_IMAGE_MIME,
  flattenCategoryTree,
  generateShortIdSlug,
  IMAGE_ACCEPT,
} from "~/utils/format";
import { EDITOR_UI } from "./editor-helpers";

export interface PostSettingsValues {
  visibility: PostVisibility;
  passwordProtected: boolean;
  slug: string;
  excerpt: string;
  cover: MediaSummary | null;
  categoryId: string | null;
  tags: TagSummary[];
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
    availableTags: TagSummary[];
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
  tagCreated: [tag: TagSummary];
  confirmProtection: [];
  pickCoverFromLibrary: [];
}>();

const password = ref("");
const unappliedPasswordPrompt = ref(false);
const mediaItems = ref<AdminMediaItem[]>([]);
const coverBusy = ref(false);
const coverError = ref<string | null>(null);
const dragOver = ref(false);
const coverFileInputRef = ref<HTMLInputElement | null>(null);

const newTagName = ref("");
const tagBusy = ref(false);
const tagError = ref<string | null>(null);
const slugInputRef = ref<HTMLInputElement | null>(null);

const isZh = computed(() => props.locale === "zh-CN");
const categoryOptions = computed(() => flattenCategoryTree(props.categoryTree));
const selectedTagIds = computed(() => new Set(props.values.tags.map((item) => item.id)));

const coverOptions = computed<MediaSummary[]>(() => {
  const current = props.values.cover;
  if (!current || mediaItems.value.some((item) => item.id === current.id)) {
    return mediaItems.value;
  }
  return [current, ...mediaItems.value];
});

const dialogFeedback = computed<DialogFeedback | null>(() => {
  if (!unappliedPasswordPrompt.value || !password.value.trim()) return null;
  return {
    tone: "info",
    message: isZh.value
      ? "你已输入访问密码但尚未应用。请先点击下方按钮应用或放弃密码后再关闭。"
      : "You typed a password without applying it. Apply or discard it below before closing.",
  };
});

watch(password, (val) => {
  if (!val.trim()) unappliedPasswordPrompt.value = false;
});

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      password.value = "";
      unappliedPasswordPrompt.value = false;
      dragOver.value = false;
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

function applyPassword() {
  const clean = password.value.trim();
  if (!clean) return;
  emit("change", { accessPassword: clean, passwordProtected: true });
  password.value = "";
  unappliedPasswordPrompt.value = false;
}

const passwordPromptRef = ref<HTMLElement | null>(null);

function requestClose() {
  if (password.value.trim()) {
    unappliedPasswordPrompt.value = true;
    void nextTick(() => {
      passwordPromptRef.value?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return;
  }
  password.value = "";
  unappliedPasswordPrompt.value = false;
  emit("close");
}

function applyPasswordAndClose() {
  applyPassword();
  emit("close");
}

function discardPasswordAndClose() {
  password.value = "";
  unappliedPasswordPrompt.value = false;
  emit("close");
}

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

function toggleTag(tag: TagSummary) {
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
    unappliedPasswordPrompt.value = false;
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
  const found = coverOptions.value.find((item) => item.id === selectedId);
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

function handleCoverDragLeave(event: DragEvent) {
  const target = event.currentTarget as HTMLElement | null;
  if (target && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) {
    return;
  }
  dragOver.value = false;
}

function focusSlug() {
  slugInputRef.value?.focus();
}

defineExpose({ focusSlug });
</script>

<template>
  <Dialog
    :open="open"
    :title="t(locale, 'editorMetaTitle')"
    variant="drawer"
    :feedback="dialogFeedback"
    :initial-focus-selector="confirmProtection ? '#edit-visibility' : '#edit-category'"
    @close="requestClose"
  >
    <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-8 content-start" :disabled="disabled">
      <!-- Protection section rendered at top when confirming a conflict -->
      <fieldset v-if="confirmProtection" class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "visibility") }}
        </legend>
        <FeedbackNote tone="error" role="alert">
          {{ t(locale, "protectionConflict") }}
        </FeedbackNote>
        <Field html-for="edit-visibility">
          <select
            id="edit-visibility"
            :aria-label="t(locale, 'visibility')"
            :value="values.visibility"
            @change="onVisibilityChange"
          >
            <option value="public">{{ t(locale, "visibilityPublic") }}</option>
            <option value="unlisted">{{ t(locale, "visibilityUnlisted") }}</option>
            <option value="private">{{ t(locale, "visibilityPrivate") }}</option>
          </select>
        </Field>
        <fieldset
          class="border-0 m-0 p-0 min-w-0 grid gap-1.5 content-start"
          :disabled="values.visibility === 'private'"
        >
          <Field :label="t(locale, 'protectedPost')" html-for="new-access-conflict">
            <input
              id="new-access-conflict"
              v-model="password"
              autocomplete="new-password"
              type="password"
              maxlength="128"
            >
          </Field>
          <div class="flex flex-wrap items-center gap-2">
            <Button :disabled="!password.trim()" @click="applyPassword">
              {{ t(locale, values.passwordProtected ? "replaceAccess" : "setAccess") }}
            </Button>
            <Button
              v-if="values.passwordProtected"
              variant="quiet"
              @click="
                emit('change', { accessPassword: null, passwordProtected: false });
                password = '';
              "
            >
              {{ t(locale, "removeAccess") }}
            </Button>
          </div>
          <FeedbackNote v-if="password.trim()" tone="warning" role="status">
            {{
              isZh ? "点击上方按钮应用此密码。" : "Click the button above to apply this password."
            }}
          </FeedbackNote>
        </fieldset>
        <p :class="EDITOR_UI.meta">{{ t(locale, "accessHint") }}</p>
        <Button variant="primary" :disabled="Boolean(password)" @click="emit('confirmProtection')">
          {{ t(locale, "confirmProtection") }}
        </Button>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupTaxonomy") }}
        </legend>

        <Field :label="t(locale, 'editorMetaCategory')" html-for="edit-category">
          <select
            id="edit-category"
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
        </Field>

        <fieldset class="px-3 py-2.5 border border-hairline m-0 min-w-0">
          <legend
            class="inline-flex items-center gap-1.5 text-[14px] text-secondary font-ui-medium px-1"
          >
            {{ t(locale, "editorMetaTags") }}
          </legend>
          <div class="flex flex-wrap items-center gap-2">
            <Checkline
              v-for="tag in availableTags"
              :key="tag.id"
              :model-value="selectedTagIds.has(tag.id)"
              class="min-h-[30px] pe-2 [overflow-wrap:anywhere]"
              @update:model-value="toggleTag(tag)"
            >
              {{ tag.name }}
            </Checkline>
          </div>
          <Field class="mt-2.5" :error="tagError">
            <FieldLine>
              <input
                id="post-settings-new-tag"
                v-model="newTagName"
                name="newTag"
                type="text"
                maxlength="64"
                :placeholder="t(locale, 'adminNewTag')"
                @input="tagError = null"
                @keydown.enter.prevent="!$event.isComposing && void handleCreateInlineTag()"
              >
              <Button
                :disabled="tagBusy || !newTagName.trim()"
                @click="void handleCreateInlineTag()"
              >
                <Plus :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                {{ t(locale, "add") }}
              </Button>
            </FieldLine>
          </Field>
        </fieldset>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupAppearance") }}
        </legend>

        <Field
          class="min-w-0 [overflow-wrap:anywhere]"
          :label="t(locale, 'editorMetaSlug')"
          html-for="edit-slug"
          :hint="`/posts/${values.slug.trim() || 'auto'} · ${t(locale, 'editorMetaSlugHint')}`"
          :error="slugError"
        >
          <FieldLine>
            <input
              id="edit-slug"
              ref="slugInputRef"
              class="font-mono"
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
            <Button @click="emit('change', { slug: generateShortIdSlug() })">
              <RefreshCw :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
              {{ t(locale, "editorMetaRandomSlug") }}
            </Button>
          </FieldLine>
        </Field>

        <Field :label="t(locale, 'editorMetaExcerpt')" html-for="edit-excerpt">
          <textarea
            id="edit-excerpt"
            rows="3"
            maxlength="500"
            :value="values.excerpt"
            @input="emit('change', { excerpt: ($event.target as HTMLTextAreaElement).value })"
          />
        </Field>

        <section
          :aria-label="t(locale, 'editorMetaCover')"
          class="min-w-0 grid gap-4 content-start px-3 py-2.5 border border-dashed border-secondary data-[over]:bg-inset"
          :data-over="dragOver ? '' : undefined"
          @dragover.prevent="dragOver = true"
          @dragleave="handleCoverDragLeave"
          @drop.prevent="
            dragOver = false;
            void uploadCoverFile($event.dataTransfer?.files?.[0]);
          "
        >
          <Field :label="t(locale, 'editorMetaCover')" html-for="edit-cover-select">
            <FieldLine>
              <select
                id="edit-cover-select"
                :value="values.cover?.id ?? ''"
                @change="onCoverSelect"
              >
                <option value="">{{ t(locale, "editorMetaCoverChoose") }}</option>
                <option v-for="item in coverOptions" :key="item.id" :value="item.id">
                  {{ item.originalName }}
                </option>
              </select>
              <Button @click="emit('pickCoverFromLibrary')">
                <ImageIcon :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
                {{ t(locale, "navMedia") }}
              </Button>
            </FieldLine>
          </Field>

          <div class="flex flex-wrap items-center gap-2">
            <Button :disabled="coverBusy" @click="coverFileInputRef?.click()">
              <Upload :size="14" :stroke-width="1.65" class="shrink-0" aria-hidden="true" />
              {{ coverBusy ? t(locale, "saving") : t(locale, "editorMetaCoverUpload") }}
            </Button>
            <input
              id="post-settings-cover-file"
              ref="coverFileInputRef"
              name="coverFile"
              type="file"
              hidden
              :accept="IMAGE_ACCEPT"
              :disabled="coverBusy"
              @change="onCoverFileInput"
            >
          </div>

          <div v-if="values.cover" class="min-w-0">
            <img
              :src="values.cover.url"
              :alt="values.cover.originalName"
              class="block w-auto max-w-full max-h-[140px] object-contain my-1.5"
            >
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <span :class="[EDITOR_UI.meta, 'min-w-0 [overflow-wrap:anywhere]']">
                {{ values.cover.originalName }}
              </span>
              <Button variant="quiet" @click="emit('change', { cover: null })">
                {{ t(locale, "remove") }}
              </Button>
            </div>
          </div>

          <FeedbackNote v-if="coverError" tone="error" role="alert">
            {{ coverError }}
          </FeedbackNote>
        </section>
      </fieldset>

      <!-- Protection section in default position when not confirming a conflict -->
      <fieldset v-if="!confirmProtection" class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "visibility") }}
        </legend>
        <Field html-for="edit-visibility">
          <select
            id="edit-visibility"
            :aria-label="t(locale, 'visibility')"
            :value="values.visibility"
            @change="onVisibilityChange"
          >
            <option value="public">{{ t(locale, "visibilityPublic") }}</option>
            <option value="unlisted">{{ t(locale, "visibilityUnlisted") }}</option>
            <option value="private">{{ t(locale, "visibilityPrivate") }}</option>
          </select>
        </Field>
        <fieldset
          class="border-0 m-0 p-0 min-w-0 grid gap-1.5 content-start"
          :disabled="values.visibility === 'private'"
        >
          <Field :label="t(locale, 'protectedPost')" html-for="new-access">
            <input
              id="new-access"
              v-model="password"
              autocomplete="new-password"
              type="password"
              maxlength="128"
            >
          </Field>
          <div class="flex flex-wrap items-center gap-2">
            <Button :disabled="!password.trim()" @click="applyPassword">
              {{ t(locale, values.passwordProtected ? "replaceAccess" : "setAccess") }}
            </Button>
            <Button
              v-if="values.passwordProtected"
              variant="quiet"
              @click="
                emit('change', { accessPassword: null, passwordProtected: false });
                password = '';
              "
            >
              {{ t(locale, "removeAccess") }}
            </Button>
          </div>
          <FeedbackNote v-if="password.trim()" tone="warning" role="status">
            {{
              isZh ? "点击上方按钮应用此密码。" : "Click the button above to apply this password."
            }}
          </FeedbackNote>
        </fieldset>
        <p :class="EDITOR_UI.meta">{{ t(locale, "accessHint") }}</p>
      </fieldset>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
        <legend
          class="p-0 mb-1 font-serif font-reading-semibold text-[20px] leading-[1.4] text-ink"
        >
          {{ t(locale, "editorMetaGroupDiscussion") }}
        </legend>
        <Checkline
          id="edit-comments"
          :model-value="values.allowComments"
          :label="t(locale, 'editorMetaAllowComments')"
          @update:model-value="emit('change', { allowComments: $event })"
        />
        <Checkline
          id="edit-pin"
          :model-value="values.pinned"
          :label="t(locale, 'editorMetaPin')"
          @update:model-value="emit('change', { pinned: $event })"
        />
      </fieldset>

      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
      >
        <span :class="EDITOR_UI.meta">{{ t(locale, "editorMetaAutoSavedHint") }}</span>
        <div
          v-if="unappliedPasswordPrompt && password.trim()"
          ref="passwordPromptRef"
          class="flex flex-wrap items-center gap-2"
        >
          <Button variant="quiet" @click="discardPasswordAndClose">
            {{ t(locale, "discardChanges") }}
          </Button>
          <Button variant="primary" @click="applyPasswordAndClose">
            {{ t(locale, values.passwordProtected ? "replaceAccess" : "setAccess") }}
          </Button>
        </div>
        <Button v-else variant="primary" @click="requestClose">
          {{ t(locale, "editorMetaDone") }}
        </Button>
      </div>
    </fieldset>
  </Dialog>
</template>
