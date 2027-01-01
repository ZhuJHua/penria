<script setup lang="ts">
import { Button, FeedbackNote, Field, PasswordInput, Select, type SelectOption } from "@penria/ui";
import { computed } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import type { PostVisibility } from "#shared/schema";

const props = defineProps<{
  locale: Locale;
  visibility: PostVisibility;
  passwordProtected: boolean;
  disabled?: boolean;
  /** Asks the author to review these settings after another session changed them. */
  confirm?: boolean;
}>();

const password = defineModel<string>("password", { required: true });

const emit = defineEmits<{
  visibilityChange: [visibility: PostVisibility];
  applyPassword: [];
  removePassword: [];
  confirm: [];
}>();

const options = computed<SelectOption<PostVisibility>[]>(() => [
  { value: "public", label: t(props.locale, "visibilityPublic") },
  { value: "unlisted", label: t(props.locale, "visibilityUnlisted") },
  { value: "private", label: t(props.locale, "visibilityPrivate") },
]);
</script>

<template>
  <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start">
    <legend
      class="p-0 mb-1 font-serif font-reading-semibold text-heading-sm leading-[1.4] text-ink"
    >
      {{ t(locale, "visibility") }}
    </legend>
    <FeedbackNote v-if="confirm" tone="error" role="alert">
      {{ t(locale, "protectionConflict") }}
    </FeedbackNote>
    <Field html-for="edit-visibility">
      <Select
        id="edit-visibility"
        :aria-label="t(locale, 'visibility')"
        :options="options"
        :model-value="visibility"
        :disabled="disabled"
        @update:model-value="emit('visibilityChange', $event)"
      />
    </Field>
    <fieldset
      class="border-0 m-0 p-0 min-w-0 grid gap-1.5 content-start"
      :disabled="visibility === 'private'"
    >
      <Field :label="t(locale, 'protectedPost')" html-for="new-access">
        <PasswordInput
          id="new-access"
          v-model="password"
          autocomplete="new-password"
          maxlength="128"
          :disabled="disabled || visibility === 'private'"
        />
      </Field>
      <div class="flex flex-wrap items-center gap-2">
        <Button :disabled="!password.trim()" @click="emit('applyPassword')">
          {{ t(locale, passwordProtected ? "replaceAccess" : "setAccess") }}
        </Button>
        <Button v-if="passwordProtected" variant="quiet" @click="emit('removePassword')">
          {{ t(locale, "removeAccess") }}
        </Button>
      </div>
      <FeedbackNote v-if="password.trim()" tone="warning" role="status">
        {{ t(locale, "accessNotApplied") }}
      </FeedbackNote>
    </fieldset>
    <p class="type-meta">{{ t(locale, "accessHint") }}</p>
    <Button v-if="confirm" variant="primary" :disabled="Boolean(password)" @click="emit('confirm')">
      {{ t(locale, "confirmProtection") }}
    </Button>
  </fieldset>
</template>
