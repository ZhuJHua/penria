<script setup lang="ts">
import { ImagePlus } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, ref, useId } from "vue";
import { t } from "#shared/i18n/admin";
import type { Moment } from "#shared/schema";
import {
  Button,
  type ControlHandle,
  FilePicker,
  Icon,
  Input,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { adminApi } from "~/utils/admin-api";
import { momentPatch } from "./moment-patch";

const props = defineProps<{
  note?: Moment;
  busy: boolean;
  commit: (action: () => Promise<unknown>, reset?: boolean) => Promise<void>;
  cancel?: () => void;
}>();

const { locale } = storeToRefs(useSiteStore());
const fieldId = useId();
const inputRef = ref<ControlHandle<HTMLTextAreaElement> | null>(null);

const contentMd = ref(props.note?.contentMd ?? "");
const tags = ref(props.note?.tags.join(", ") ?? "");
const privateNote = ref(props.note?.visibility === "private");
const pinned = ref(props.note?.pinned ?? false);
const upload = ref(false);
const failed = ref(false);

const names = computed(() =>
  props.note && tags.value === props.note.tags.join(", ")
    ? props.note.tags
    : [
        ...new Set(
          tags.value
            .split(/[,，]/)
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ],
);

const invalid = computed(
  () => names.value.length > 12 || names.value.some((name) => name.length > 32),
);

const visibilityOptions = computed<SelectOption<"public" | "private">[]>(() => [
  { value: "public", label: t(locale.value, "visibilityPublic") },
  { value: "private", label: t(locale.value, "momentOnlyMe") },
]);

async function attach(image: File) {
  const start = inputRef.value?.element?.selectionStart ?? contentMd.value.length;
  upload.value = true;
  failed.value = false;
  try {
    const media = await adminApi.uploadMedia(image);
    contentMd.value = `${contentMd.value.slice(0, start)}\n![](/api/media/${media.id})\n${contentMd.value.slice(start)}`;
  } catch {
    failed.value = true;
  } finally {
    upload.value = false;
  }
}

function onFileSelect(files: File[]) {
  const image = files[0];
  if (image) void attach(image);
}

function onSubmit() {
  const data = {
    contentMd: contentMd.value,
    tags: names.value,
    pinned: pinned.value,
    visibility: privateNote.value ? ("private" as const) : ("public" as const),
  };
  void props.commit(
    () =>
      props.note
        ? adminApi.updateMoment(props.note.id, momentPatch(props.note, data))
        : adminApi.createMoment(data),
    !props.note,
  );
}
</script>

<template>
  <fieldset
    :disabled="props.busy || upload"
    class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start mb-6"
  >
    <Textarea
      :id="`${fieldId}-content`"
      ref="inputRef"
      v-model="contentMd"
      name="contentMd"
      class="min-h-36 leading-[1.65]"
      :rows="5"
      :aria-label="t(locale, 'navMoments')"
      :placeholder="t(locale, 'momentWrite')"
      maxlength="10000"
    />
    <Input
      :id="`${fieldId}-tags`"
      v-model="tags"
      name="tags"
      :invalid="invalid"
      :aria-label="t(locale, 'editorMetaTags')"
      :placeholder="t(locale, 'momentTags')"
    />
    <p v-if="invalid" role="alert" data-tone="error" class="text-[14px] text-feedback-text">
      {{ t(locale, "momentTagLimit") }}
    </p>
    <p v-if="failed" role="alert" data-tone="error" class="text-[14px] text-feedback-text">
      {{ t(locale, "errorGeneric") }}
    </p>
    <div class="flex flex-wrap items-center gap-3 min-w-0">
      <FilePicker
        :id="`${fieldId}-image`"
        name="image"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        :disabled="props.busy || upload"
        @select="onFileSelect"
      >
        <template #default="{ open, disabled }">
          <Button variant="quiet" :disabled="disabled" @click="open">
            <Icon :icon="ImagePlus" :size="16" />
            {{ t(locale, "editorToolImage") }}
          </Button>
        </template>
      </FilePicker>
      <Select
        :id="`${fieldId}-visibility`"
        name="visibility"
        size="compact"
        class="w-auto min-w-[132px]"
        :aria-label="t(locale, 'visibility')"
        :model-value="privateNote ? 'private' : 'public'"
        :options="visibilityOptions"
        @update:model-value="(val) => (privateNote = val === 'private')"
      />
      <Switch
        :id="props.note ? 'edit-pin-moment' : 'pin-moment'"
        v-model="pinned"
        :label="t(locale, 'pinMoment')"
      />
      <Button v-if="props.cancel" variant="quiet" @click="props.cancel">
        {{ t(locale, "cancel") }}
      </Button>
      <Button
        variant="primary"
        :disabled="!contentMd.trim() || invalid || contentMd.length > 10000"
        @click="onSubmit"
      >
        {{ t(locale, props.note ? "save" : "editorActionPublish") }}
      </Button>
    </div>
  </fieldset>
</template>
