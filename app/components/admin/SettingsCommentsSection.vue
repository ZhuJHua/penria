<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import { t } from "#shared/i18n/admin";
import type { CommentModerationPolicy, CommentSettings, SiteSettings } from "#shared/schema";
import {
  Button,
  FeedbackNote,
  Field,
  NumberInput,
  Select,
  type SelectOption,
  Switch,
  Textarea,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { parseBlockedWords } from "./format";

const props = defineProps<{
  comments: CommentSettings;
}>();

const emit = defineEmits<{
  updated: [next: SiteSettings];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const baseline = ref<CommentSettings>(props.comments);
const moderation = ref<CommentModerationPolicy>(props.comments.moderation);
const maxLinks = ref<number | null>(props.comments.maxLinks);
const blockedText = ref(props.comments.blockedWords.join("\n"));
const requireEmail = ref(props.comments.requireEmail);
const gravatarEnabled = ref(props.comments.gravatarEnabled);
const saving = ref(false);
const error = ref("");

const moderationOptions = computed<SelectOption<CommentModerationPolicy>[]>(() => [
  { value: "none", label: t(locale.value, "commentsPolicyNone") },
  { value: "first-time", label: t(locale.value, "commentsPolicyFirstTime") },
  { value: "all", label: t(locale.value, "commentsPolicyAll") },
]);

function applyDraftFrom(source: CommentSettings) {
  moderation.value = source.moderation;
  maxLinks.value = source.maxLinks;
  blockedText.value = source.blockedWords.join("\n");
  requireEmail.value = source.requireEmail;
  gravatarEnabled.value = source.gravatarEnabled;
  error.value = "";
}

const parsedWords = computed(() => parseBlockedWords(blockedText.value));
const parsedMaxLinks = computed(() => {
  const raw = maxLinks.value;
  if (raw === null || Number.isNaN(raw)) return 0;
  return Math.max(0, Math.min(50, Math.trunc(raw)));
});

const dirty = computed(
  () =>
    moderation.value !== baseline.value.moderation ||
    parsedMaxLinks.value !== baseline.value.maxLinks ||
    requireEmail.value !== baseline.value.requireEmail ||
    gravatarEnabled.value !== baseline.value.gravatarEnabled ||
    parsedWords.value.join("\n") !== baseline.value.blockedWords.join("\n"),
);

watch(
  dirty,
  (isDirty) => {
    emit("dirtyChange", isDirty);
  },
  { immediate: true },
);

async function handleSubmit() {
  error.value = "";
  saving.value = true;
  try {
    const res = await adminApi.updateSettings({
      comments: {
        moderation: moderation.value,
        maxLinks: parsedMaxLinks.value,
        blockedWords: parsedWords.value,
        requireEmail: requireEmail.value,
        gravatarEnabled: gravatarEnabled.value,
      },
    });
    baseline.value = res.settings.comments;
    applyDraftFrom(res.settings.comments);
    emit("updated", res.settings);
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    error.value = err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    id="comment-policy"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-180 ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-comments-heading"
  >
    <h2
      id="settings-comments-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupComments") }}
    </h2>

    <form class="grid gap-4 content-start" novalidate @submit.prevent="handleSubmit">
      <FeedbackNote v-if="error" tone="error">{{ error }}</FeedbackNote>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start" :disabled="saving">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field :label="t(locale, 'commentsPolicyRule')" html-for="comments-moderation">
            <Select
              id="comments-moderation"
              :model-value="moderation"
              :options="moderationOptions"
              @update:model-value="(val) => val && (moderation = val)"
            />
          </Field>

          <Field :label="t(locale, 'commentsPolicyMaxLinks')" html-for="comments-max-links">
            <NumberInput id="comments-max-links" v-model="maxLinks" :min="0" :max="50" :step="1" />
          </Field>

          <Field
            :label="t(locale, 'commentsPolicyBlockedWords')"
            html-for="comments-blocked-words"
            :hint="t(locale, 'commentsPolicyBlockedWordsHint')"
            span-all
          >
            <Textarea id="comments-blocked-words" v-model="blockedText" :rows="4" />
          </Field>
        </div>

        <Switch
          id="comments-require-email"
          v-model="requireEmail"
          :label="t(locale, 'commentsPolicyRequireEmail')"
        />
        <Switch
          id="comments-gravatar"
          v-model="gravatarEnabled"
          :label="t(locale, 'commentsPolicyGravatar')"
        />

        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ t(locale, dirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button type="button" :disabled="saving || !dirty" @click="applyDraftFrom(baseline)">
              {{ t(locale, "discardChanges") }}
            </Button>
            <Button type="submit" variant="primary" :disabled="saving || !dirty">
              {{ saving ? t(locale, "saving") : t(locale, "commentsPolicySave") }}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  </section>
</template>
