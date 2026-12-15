<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "#shared/i18n";
import type { CommentModerationPolicy, CommentSettings, SiteSettings } from "#shared/schema";
import { Button, Checkline, FeedbackNote, Field, getFieldDescribedBy } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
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

const { locale, toast } = useAdminLocale();

const baseline = ref<CommentSettings>(props.comments);
const moderation = ref<CommentModerationPolicy>(props.comments.moderation);
const maxLinks = ref(String(props.comments.maxLinks));
const blockedText = ref(props.comments.blockedWords.join("\n"));
const requireEmail = ref(props.comments.requireEmail);
const gravatarEnabled = ref(props.comments.gravatarEnabled);
const saving = ref(false);
const error = ref("");

function applyDraftFrom(source: CommentSettings) {
  moderation.value = source.moderation;
  maxLinks.value = String(source.maxLinks);
  blockedText.value = source.blockedWords.join("\n");
  requireEmail.value = source.requireEmail;
  gravatarEnabled.value = source.gravatarEnabled;
  error.value = "";
}

const parsedWords = computed(() => parseBlockedWords(blockedText.value));
const parsedMaxLinks = computed(() =>
  Math.max(0, Math.min(50, Number.parseInt(maxLinks.value, 10) || 0)),
);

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
    class="settings-section"
    tabindex="-1"
    aria-labelledby="settings-comments-heading"
  >
    <h2 id="settings-comments-heading" class="section-title">
      {{ t(locale, "settingsGroupComments") }}
    </h2>

    <form class="form-stack" novalidate @submit.prevent="handleSubmit">
      <FeedbackNote v-if="error" tone="error">{{ error }}</FeedbackNote>

      <fieldset class="od-fieldset form-stack" :disabled="saving">
        <div class="form-grid">
          <Field :label="t(locale, 'commentsPolicyRule')" html-for="comments-moderation">
            <select id="comments-moderation" v-model="moderation">
              <option value="none">{{ t(locale, "commentsPolicyNone") }}</option>
              <option value="first-time">{{ t(locale, "commentsPolicyFirstTime") }}</option>
              <option value="all">{{ t(locale, "commentsPolicyAll") }}</option>
            </select>
          </Field>

          <Field :label="t(locale, 'commentsPolicyMaxLinks')" html-for="comments-max-links">
            <input
              id="comments-max-links"
              v-model="maxLinks"
              type="number"
              min="0"
              max="50"
              step="1"
            >
          </Field>

          <Field
            :label="t(locale, 'commentsPolicyBlockedWords')"
            html-for="comments-blocked-words"
            :hint="t(locale, 'commentsPolicyBlockedWordsHint')"
            span-all
          >
            <textarea
              id="comments-blocked-words"
              v-model="blockedText"
              rows="4"
              :aria-describedby="getFieldDescribedBy('comments-blocked-words', { hint: true })"
            />
          </Field>
        </div>

        <Checkline v-model="requireEmail" :label="t(locale, 'commentsPolicyRequireEmail')" />
        <Checkline v-model="gravatarEnabled" :label="t(locale, 'commentsPolicyGravatar')" />

        <div class="settings-section-footer">
          <span class="meta">
            {{ t(locale, dirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="od-cluster">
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
