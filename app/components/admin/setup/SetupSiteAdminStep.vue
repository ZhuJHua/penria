<script setup lang="ts">
import { ArrowLeft } from "@lucide/vue";
import { type Locale, t } from "#shared/i18n/admin";
import { Button, Field, FormGroup, getFieldDescribedBy, Icon } from "~/components/ui";
import type { SiteFormState } from "../setup-helpers";
import type { SiteFieldErrors } from "./types";

const props = defineProps<{
  locale: Locale;
  site: SiteFormState;
  errors: SiteFieldErrors;
}>();

const emit = defineEmits<{
  updateSite: [patch: Partial<SiteFormState>];
  clearError: [field: keyof SiteFieldErrors];
  back: [];
  submit: [];
}>();

function onInput(field: keyof SiteFormState, value: string, errorKey?: keyof SiteFieldErrors) {
  emit("updateSite", { [field]: value });
  if (errorKey && props.errors[errorKey]) {
    emit("clearError", errorKey);
  }
}
</script>

<template>
  <form class="grid gap-6 content-start min-w-0" novalidate @submit.prevent="emit('submit')">
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(props.locale, "setupStepCreateSite") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(props.locale, "setupSiteDesc") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <FormGroup :legend="t(props.locale, 'setupSiteGroupInfo')">
        <Field
          :label="t(props.locale, 'setupFieldSiteName')"
          html-for="setup-site-name"
          required
          :error="props.errors.name"
        >
          <input
            id="setup-site-name"
            :value="props.site.name"
            maxlength="80"
            required
            autocomplete="off"
            :aria-invalid="props.errors.name ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy('setup-site-name', { error: Boolean(props.errors.name) })
            "
            @input="onInput('name', ($event.target as HTMLInputElement).value, 'name')"
          >
        </Field>

        <Field :label="t(props.locale, 'setupFieldTagline')" html-for="setup-site-tagline">
          <input
            id="setup-site-tagline"
            :value="props.site.tagline"
            maxlength="100"
            autocomplete="off"
            @input="onInput('tagline', ($event.target as HTMLInputElement).value)"
          >
        </Field>
      </FormGroup>

      <FormGroup :legend="t(props.locale, 'setupAdminSubheading')">
        <div
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field
            :label="t(props.locale, 'setupFieldAdminName')"
            html-for="setup-admin-name"
            required
            :error="props.errors.adminName"
          >
            <input
              id="setup-admin-name"
              :value="props.site.adminName"
              maxlength="48"
              required
              autocomplete="nickname"
              :aria-invalid="props.errors.adminName ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-name', { error: Boolean(props.errors.adminName) })
              "
              @input="onInput('adminName', ($event.target as HTMLInputElement).value, 'adminName')"
            >
          </Field>

          <Field
            :label="t(props.locale, 'setupFieldEmail')"
            html-for="setup-admin-email"
            required
            :error="props.errors.email"
          >
            <input
              id="setup-admin-email"
              :value="props.site.email"
              type="email"
              maxlength="254"
              required
              autocomplete="email"
              :aria-invalid="props.errors.email ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-email', { error: Boolean(props.errors.email) })
              "
              @input="onInput('email', ($event.target as HTMLInputElement).value, 'email')"
            >
          </Field>

          <Field
            :label="t(props.locale, 'setupFieldAdminPassword')"
            html-for="setup-admin-password"
            password-toggle
            required
            :hint="t(props.locale, 'setupPasswordHint')"
            :error="props.errors.password"
          >
            <input
              id="setup-admin-password"
              :value="props.site.password"
              type="password"
              maxlength="128"
              required
              autocomplete="new-password"
              :aria-invalid="props.errors.password ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-password', {
                  hint: true,
                  error: Boolean(props.errors.password),
                })
              "
              @input="onInput('password', ($event.target as HTMLInputElement).value, 'password')"
            >
          </Field>

          <Field
            :label="t(props.locale, 'setupFieldConfirmPassword')"
            html-for="setup-admin-confirm"
            password-toggle
            required
            :error="props.errors.confirmPassword"
          >
            <input
              id="setup-admin-confirm"
              :value="props.site.confirmPassword"
              type="password"
              maxlength="128"
              required
              autocomplete="new-password"
              :aria-invalid="props.errors.confirmPassword ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-admin-confirm', {
                  error: Boolean(props.errors.confirmPassword),
                })
              "
              @input="
                onInput(
                  'confirmPassword',
                  ($event.target as HTMLInputElement).value,
                  'confirmPassword',
                )
              "
            >
          </Field>
        </div>
      </FormGroup>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button @click="emit('back')">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(props.locale, "setupBtnBack") }}
      </Button>
      <Button type="submit" variant="primary">
        {{ t(props.locale, "setupBtnContinue") }}
      </Button>
    </div>
  </form>
</template>
