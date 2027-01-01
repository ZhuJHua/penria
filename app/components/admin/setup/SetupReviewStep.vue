<script setup lang="ts">
import { ArrowLeft } from "@lucide/vue";
import {
  Button,
  type ControlHandle,
  Disclosure,
  FeedbackNote,
  Field,
  Heading,
  Icon,
  Input,
  PasswordInput,
  Surface,
} from "@penria/ui";
import { ref } from "vue";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { OpenSetupState } from "#shared/schema";
import {
  formatMaskedServiceEndpoint,
  getEffectiveDriverLabel,
  SERVICE_KEYS,
  type ServicesFormState,
  type SiteFormState,
} from "../setup-helpers";
import { serviceTitle } from "./types";

const props = defineProps<{
  locale: Locale;
  initialState: OpenSetupState;
  services: ServicesFormState;
  site: SiteFormState;
  reuse: boolean;
  hasDetectedBaseUrl: boolean;
  requiresManualSecret: boolean;
  baseUrlError: string | null;
  authSecretError: string | null;
  launchError: string | null;
}>();

const authSecret = defineModel<string>("authSecret", { required: true });
const secretDetailsOpen = defineModel<boolean>("secretDetailsOpen", { required: true });

const emit = defineEmits<{
  updateBaseUrl: [value: string];
  clearBaseUrlError: [];
  clearAuthSecretError: [];
  back: [];
  submit: [];
}>();

const authSecretInputRef = ref<ControlHandle<HTMLInputElement> | null>(null);

defineExpose({
  focusAuthSecret: () => authSecretInputRef.value?.focus(),
});
</script>

<template>
  <form class="grid gap-6 content-start min-w-0" novalidate @submit.prevent="emit('submit')">
    <div class="grid gap-1.5">
      <Heading :level="1" size="lg" id="setup-stage-title" tabindex="-1">
        {{ t(props.locale, props.reuse ? "setupStepReconnect" : "setupStepLaunch") }}
      </Heading>
      <p v-if="props.reuse" class="type-meta">
        {{ t(props.locale, "setupReviewReuseNotice") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <Field
        :label="t(props.locale, 'setupFieldBaseUrl')"
        html-for="setup-review-base"
        :required="!props.initialState.lockedByEnv.baseUrl"
        :hint="
          props.initialState.lockedByEnv.baseUrl
            ? t(props.locale, 'setupEnvManagedNotice')
            : props.hasDetectedBaseUrl
              ? t(props.locale, 'setupBaseUrlDetectedHint')
              : t(props.locale, 'setupBaseUrlManualHint')
        "
        :error="props.baseUrlError"
      >
        <Input
          id="setup-review-base"
          :model-value="props.site.baseUrl"
          type="url"
          placeholder="https://blog.example.com"
          autocomplete="off"
          :required="!props.initialState.lockedByEnv.baseUrl"
          :disabled="props.initialState.lockedByEnv.baseUrl"
          @update:model-value="
            (val) => {
              emit('updateBaseUrl', val);
              if (props.baseUrlError) emit('clearBaseUrlError');
            }
          "
        />
      </Field>

      <div class="grid gap-4 content-start">
        <p v-if="props.initialState.lockedByEnv.authSecret" class="type-meta">
          <strong>AUTH_SECRET</strong> · {{ t(props.locale, "setupSecretSourceEnv") }}
        </p>

        <Surface v-else-if="props.requiresManualSecret">
          <FeedbackNote tone="warning">
            {{ t(props.locale, "setupReviewTwoFactorNotice") }}
          </FeedbackNote>
          <Field
            label="AUTH_SECRET"
            html-for="setup-auth-secret"
            required
            :hint="t(props.locale, 'setupSecretSourceManualRequired')"
            :error="props.authSecretError"
          >
            <PasswordInput
              ref="authSecretInputRef"
              id="setup-auth-secret"
              v-model="authSecret"
              autocomplete="off"
              :spellcheck="false"
              required
              @input="props.authSecretError && emit('clearAuthSecretError')"
            />
          </Field>
        </Surface>

        <template v-else>
          <p class="type-meta">
            <strong>AUTH_SECRET</strong> ·
            {{
              t(
                props.locale,
                props.initialState.existingAuthSecretPresent
                  ? "setupSecretSourceFile"
                  : "setupSecretSourceAuto",
              )
            }}
          </p>
          <Disclosure
            v-model:open="secretDetailsOpen"
            :label="t(props.locale, 'setupReviewAuthSecretToggle')"
          >
            <div class="grid pt-2">
              <Field
                label="AUTH_SECRET"
                html-for="setup-auth-secret"
                :hint="t(props.locale, 'setupReviewAuthSecretHint')"
                :error="props.authSecretError"
              >
                <PasswordInput
                  ref="authSecretInputRef"
                  id="setup-auth-secret"
                  v-model="authSecret"
                  autocomplete="off"
                  :spellcheck="false"
                  @input="props.authSecretError && emit('clearAuthSecretError')"
                />
              </Field>
            </div>
          </Disclosure>
        </template>
      </div>

      <Surface class="gap-3 p-3.5 sm:px-5 sm:py-4">
        <dl class="m-0 p-0 divide-y divide-hairline">
          <div
            class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <dt class="type-meta">
              {{ t(props.locale, "setupReviewDeployment") }}
            </dt>
            <dd class="m-0 wrap-anywhere">
              {{ t(props.locale, props.reuse ? "setupReviewModeReuse" : "setupReviewModeNew") }}
            </dd>
          </div>
          <div
            v-if="props.reuse && props.services.database.existingSite"
            class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <dt class="type-meta">
              {{ t(props.locale, "setupReviewSite") }}
            </dt>
            <dd class="m-0 wrap-anywhere">
              <strong>{{ props.services.database.existingSite.title || "Penria" }}</strong>
              <div class="type-meta">
                {{
                  tf(props.locale, "setupReviewExistingStats", {
                    posts: props.services.database.existingSite.postCount,
                    admins: props.services.database.existingSite.adminCount,
                  })
                }}
              </div>
            </dd>
          </div>
          <template v-else>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="type-meta">
                {{ t(props.locale, "setupReviewSite") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                <strong>{{ props.site.name.trim() || "Penria" }}</strong>
                <div v-if="props.site.tagline.trim()" class="type-meta">
                  {{ props.site.tagline.trim() }}
                </div>
                <div class="type-meta">
                  {{ t(props.locale, props.site.defaultLocale === "en" ? "localeEn" : "localeZh") }}
                </div>
              </dd>
            </div>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="type-meta">
                {{ t(props.locale, "setupReviewAdmin") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                {{ props.site.adminName.trim() }} · {{ props.site.email.trim() }}
              </dd>
            </div>
          </template>
        </dl>

        <Disclosure :label="t(props.locale, 'setupServiceSummaryToggle')">
          <dl class="m-0 p-0 mt-2 divide-y divide-hairline">
            <div
              v-for="key in SERVICE_KEYS"
              :key="key"
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="type-meta">
                {{ serviceTitle(props.locale, key) }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                {{
                  getEffectiveDriverLabel(
                    props.locale,
                    props.initialState,
                    props.services,
                    key,
                    true,
                  )
                }}{{
                  !props.initialState.lockedByEnv[key] && props.services[key].driver === "external"
                    ? ` · ${formatMaskedServiceEndpoint(key, props.services)}`
                    : ""
                }}
              </dd>
            </div>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="type-meta">
                {{ t(props.locale, "setupReviewLocalMedia") }}
              </dt>
              <dd class="m-0 wrap-anywhere">/data/uploads</dd>
            </div>
          </dl>
        </Disclosure>
      </Surface>
    </div>

    <FeedbackNote v-if="props.launchError" tone="error">{{ props.launchError }}</FeedbackNote>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button @click="emit('back')">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(props.locale, "setupBtnBack") }}
      </Button>
      <Button type="submit" variant="primary">
        {{ t(props.locale, props.reuse ? "setupBtnConnectExisting" : "setupBtnLaunch") }}
      </Button>
    </div>
  </form>
</template>
