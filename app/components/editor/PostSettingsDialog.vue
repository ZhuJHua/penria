<script setup lang="ts">
import { Image as ImageIcon, Plus, RefreshCw } from "@lucide/vue";
import {
  Button,
  Checkline,
  type ControlHandle,
  Dialog,
  type DialogFeedback,
  FeedbackNote,
  Field,
  FieldLine,
  FilePicker,
  FormGroup,
  Icon,
  Input,
  prefersReducedMotion,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "@penria/ui";
import { computed, nextTick, ref, watch } from "vue";
import type { AdminMediaItem, CategoryTreeNode, MediaSummary, TagSummary } from "#shared/contracts";
import { type Locale, t } from "#shared/i18n/admin";
import type { PostVisibility } from "#shared/schema";
import { useFileDrop } from "~/composables/useFileDrop";
import { adminApi } from "~/utils/admin-api";
import {
  ALLOWED_IMAGE_MIME,
  flattenCategoryTree,
  generateShortIdSlug,
  IMAGE_ACCEPT,
} from "~/utils/format";
import PostVisibilityFields from "./PostVisibilityFields.vue";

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
/** Locked while uploading, since the uploaded cover replaces the current choice. */
const coverLocked = computed(() => props.disabled || coverBusy.value);
const coverError = ref<string | null>(null);

const newTagName = ref("");
const tagBusy = ref(false);
const tagError = ref<string | null>(null);
const slugInputRef = ref<ControlHandle<HTMLInputElement> | null>(null);

const categoryOptions = computed(() => flattenCategoryTree(props.categoryTree));
const selectedTagIds = computed(() => new Set(props.values.tags.map((item) => item.id)));

const categorySelectOptions = computed<SelectOption[]>(() =>
  categoryOptions.value.map((cat) => ({ value: cat.id, label: cat.label })),
);

const coverOptions = computed<MediaSummary[]>(() => {
  const current = props.values.cover;
  if (!current || mediaItems.value.some((item) => item.id === current.id)) {
    return mediaItems.value;
  }
  return [current, ...mediaItems.value];
});

const coverSelectOptions = computed<SelectOption[]>(() =>
  coverOptions.value.map((item) => ({ value: item.id, label: item.originalName })),
);

const dialogFeedback = computed<DialogFeedback | null>(() => {
  if (!unappliedPasswordPrompt.value || !password.value.trim()) return null;
  return {
    tone: "info",
    message: t(props.locale, "accessUnappliedClose"),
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

function removePassword() {
  emit("change", { accessPassword: null, passwordProtected: false });
  password.value = "";
}

const passwordPromptRef = ref<HTMLElement | null>(null);

function requestClose() {
  if (password.value.trim()) {
    unappliedPasswordPrompt.value = true;
    void nextTick(() => {
      passwordPromptRef.value?.scrollIntoView({
        block: "nearest",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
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
  if (coverLocked.value || !file) return;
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
    emit("change", { cover: uploaded });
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

function onVisibilityChange(visibility: PostVisibility) {
  if (visibility === "private") {
    password.value = "";
    unappliedPasswordPrompt.value = false;
    emit("change", { visibility, passwordProtected: false, accessPassword: null });
  } else {
    emit("change", { visibility });
  }
}

function onCoverSelect(selectedId: string | null) {
  if (!selectedId) {
    emit("change", { cover: null });
    return;
  }
  const found = coverOptions.value.find((item) => item.id === selectedId);
  if (found) emit("change", { cover: found });
}

const { dragging, dropListeners } = useFileDrop((file) => void uploadCoverFile(file));

function handleOpenAutoFocus(event: Event) {
  if (!props.slugError) return;
  event.preventDefault();
  slugInputRef.value?.focus();
}
</script>

<template>
  <Dialog
    :open="open"
    :title="t(locale, 'editorMetaTitle')"
    variant="drawer"
    :feedback="dialogFeedback"
    @open-auto-focus="handleOpenAutoFocus"
    @close="requestClose"
  >
    <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-8 content-start" :disabled="disabled">
      <!-- A conflict to confirm comes first. -->
      <PostVisibilityFields
        v-if="confirmProtection"
        v-model:password="password"
        confirm
        :locale="locale"
        :visibility="values.visibility"
        :password-protected="values.passwordProtected"
        :disabled="disabled"
        @visibility-change="onVisibilityChange"
        @apply-password="applyPassword"
        @remove-password="removePassword"
        @confirm="emit('confirmProtection')"
      />

      <FormGroup :legend="t(locale, 'editorMetaGroupTaxonomy')">
        <Field :label="t(locale, 'editorMetaCategory')" html-for="edit-category">
          <Select
            :options="categorySelectOptions"
            :model-value="values.categoryId"
            :empty-label="t(locale, 'uncategorized')"
            :disabled="disabled"
            @update:model-value="emit('change', { categoryId: $event })"
          />
        </Field>

        <fieldset class="px-3 py-2.5 border border-hairline m-0 min-w-0">
          <legend
            class="inline-flex items-center gap-1.5 text-control text-secondary font-ui-medium px-1"
          >
            {{ t(locale, "editorMetaTags") }}
          </legend>
          <div class="flex flex-wrap items-center gap-2">
            <Checkline
              v-for="tag in availableTags"
              :key="tag.id"
              :model-value="selectedTagIds.has(tag.id)"
              :disabled="disabled"
              class="min-h-[30px] pe-2 [overflow-wrap:anywhere]"
              @update:model-value="toggleTag(tag)"
            >
              {{ tag.name }}
            </Checkline>
          </div>
          <Field class="mt-2.5" html-for="post-settings-new-tag" :error="tagError">
            <FieldLine>
              <Input
                id="post-settings-new-tag"
                v-model="newTagName"
                name="newTag"
                type="text"
                maxlength="64"
                :disabled="disabled"
                :aria-label="t(locale, 'adminNewTag')"
                :placeholder="t(locale, 'adminNewTag')"
                @input="tagError = null"
                @keydown.enter.prevent="!$event.isComposing && void handleCreateInlineTag()"
              />
              <Button
                :disabled="tagBusy || !newTagName.trim()"
                @click="void handleCreateInlineTag()"
              >
                <Icon :icon="Plus" :size="14" />
                {{ t(locale, "add") }}
              </Button>
            </FieldLine>
          </Field>
        </fieldset>
      </FormGroup>

      <FormGroup :legend="t(locale, 'editorMetaGroupAppearance')">
        <Field
          class="min-w-0 [overflow-wrap:anywhere]"
          :label="t(locale, 'editorMetaSlug')"
          html-for="edit-slug"
          :hint="`/posts/${values.slug.trim() || 'auto'} · ${t(locale, 'editorMetaSlugHint')}`"
          :error="slugError"
        >
          <FieldLine>
            <Input
              id="edit-slug"
              ref="slugInputRef"
              monospace
              maxlength="120"
              spellcheck="false"
              autocomplete="off"
              :disabled="disabled"
              :model-value="values.slug"
              @update:model-value="emit('change', { slug: $event.toLowerCase() })"
            />
            <Button @click="emit('change', { slug: generateShortIdSlug() })">
              <Icon :icon="RefreshCw" :size="14" />
              {{ t(locale, "editorMetaRandomSlug") }}
            </Button>
          </FieldLine>
        </Field>

        <Field :label="t(locale, 'editorMetaExcerpt')" html-for="edit-excerpt">
          <Textarea
            :rows="3"
            maxlength="500"
            :disabled="disabled"
            :model-value="values.excerpt"
            @update:model-value="emit('change', { excerpt: $event })"
          />
        </Field>

        <section
          :aria-label="t(locale, 'editorMetaCover')"
          class="min-w-0 grid gap-4 content-start px-3 py-2.5 border border-dashed border-secondary data-[over]:bg-inset"
          :data-over="dragging ? '' : undefined"
          v-on="dropListeners"
        >
          <Field :label="t(locale, 'editorMetaCover')" html-for="edit-cover-select">
            <FieldLine>
              <Select
                id="edit-cover-select"
                :options="coverSelectOptions"
                :model-value="values.cover?.id ?? null"
                :empty-label="t(locale, 'editorMetaCoverChoose')"
                :disabled="coverLocked"
                @update:model-value="onCoverSelect"
              />
              <Button :disabled="coverLocked" @click="emit('pickCoverFromLibrary')">
                <Icon :icon="ImageIcon" :size="14" />
                {{ t(locale, "navMedia") }}
              </Button>
            </FieldLine>
          </Field>

          <div class="flex flex-wrap items-center gap-2">
            <FilePicker
              id="post-settings-cover-file"
              :accept="IMAGE_ACCEPT"
              :disabled="coverLocked"
              :label="coverBusy ? t(locale, 'saving') : t(locale, 'editorMetaCoverUpload')"
              @select="void uploadCoverFile($event[0])"
            />
          </div>

          <div v-if="values.cover" class="min-w-0">
            <img
              :src="values.cover.url"
              :alt="values.cover.originalName"
              class="block w-auto max-w-full max-h-[140px] object-contain my-1.5"
            >
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <span class="type-meta min-w-0 [overflow-wrap:anywhere]">
                {{ values.cover.originalName }}
              </span>
              <Button
                variant="quiet"
                :disabled="coverLocked"
                @click="emit('change', { cover: null })"
              >
                {{ t(locale, "remove") }}
              </Button>
            </div>
          </div>

          <FeedbackNote v-if="coverError" tone="error" role="alert">
            {{ coverError }}
          </FeedbackNote>
        </section>
      </FormGroup>

      <PostVisibilityFields
        v-if="!confirmProtection"
        v-model:password="password"
        :locale="locale"
        :visibility="values.visibility"
        :password-protected="values.passwordProtected"
        :disabled="disabled"
        @visibility-change="onVisibilityChange"
        @apply-password="applyPassword"
        @remove-password="removePassword"
      />

      <FormGroup :legend="t(locale, 'editorMetaGroupDiscussion')">
        <Switch
          id="edit-comments"
          :model-value="values.allowComments"
          :label="t(locale, 'editorMetaAllowComments')"
          :disabled="disabled"
          @update:model-value="emit('change', { allowComments: $event })"
        />
        <Switch
          id="edit-pin"
          :model-value="values.pinned"
          :label="t(locale, 'editorMetaPin')"
          :disabled="disabled"
          @update:model-value="emit('change', { pinned: $event })"
        />
      </FormGroup>

      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
      >
        <span class="type-meta">{{ t(locale, "editorMetaAutoSavedHint") }}</span>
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
