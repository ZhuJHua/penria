<script setup lang="ts">
import { ImagePlus } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, ref, useId } from "vue";
import { t } from "#shared/i18n/admin";
import type { Moment } from "#shared/schema";
import { Button, Checkline, Icon } from "~/components/ui";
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
const fileRef = ref<HTMLInputElement | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);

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

async function attach(image: File) {
  const start = inputRef.value?.selectionStart ?? contentMd.value.length;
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

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const image = input.files?.[0];
  if (image) void attach(image);
  input.value = "";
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
    <textarea
      :id="`${fieldId}-content`"
      ref="inputRef"
      v-model="contentMd"
      name="contentMd"
      class="w-full min-w-0 max-w-full min-h-36 resize-y leading-[1.65] px-3 py-2 border border-hairline rounded-[2px] bg-paper text-ink transition-colors duration-180 ease-out focus:border-secondary"
      rows="5"
      :aria-label="t(locale, 'navMoments')"
      :placeholder="t(locale, 'momentWrite')"
      maxlength="10000"
    />
    <input
      :id="`${fieldId}-tags`"
      v-model="tags"
      name="tags"
      class="w-full min-w-0 max-w-full min-h-[42px] px-3 py-2 border border-hairline rounded-[2px] bg-paper text-ink transition-colors duration-180 ease-out focus:border-secondary aria-[invalid=true]:border-danger-accent"
      :aria-invalid="invalid"
      :aria-label="t(locale, 'editorMetaTags')"
      :placeholder="t(locale, 'momentTags')"
    >
    <p v-if="invalid" role="alert" data-tone="error" class="text-[14px] text-feedback-text">
      {{ t(locale, "momentTagLimit") }}
    </p>
    <input
      :id="`${fieldId}-image`"
      ref="fileRef"
      name="image"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
      @change="onFileChange"
    >
    <p v-if="failed" role="alert" data-tone="error" class="text-[14px] text-feedback-text">
      {{ t(locale, "errorGeneric") }}
    </p>
    <div class="flex flex-wrap items-center gap-3 min-w-0">
      <Button variant="quiet" @click="fileRef?.click()">
        <Icon :icon="ImagePlus" :size="16" />
        {{ t(locale, "editorToolImage") }}
      </Button>
      <select
        :id="`${fieldId}-visibility`"
        name="visibility"
        class="min-h-11 md:min-h-9 px-2.5 py-1 border border-hairline rounded-[2px] bg-paper text-secondary text-[14px]/[1.5] font-sans font-ui-medium transition-colors duration-160 ease-ink hover:text-ink hover:bg-inset focus:border-secondary"
        :aria-label="t(locale, 'visibility')"
        :value="privateNote ? 'private' : 'public'"
        @change="privateNote = ($event.target as HTMLSelectElement).value === 'private'"
      >
        <option value="public">{{ t(locale, "visibilityPublic") }}</option>
        <option value="private">{{ t(locale, "momentOnlyMe") }}</option>
      </select>
      <Checkline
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
