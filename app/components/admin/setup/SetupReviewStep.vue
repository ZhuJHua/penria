<script setup lang="ts">
import { ArrowLeft, ChevronRight } from "@lucide/vue";
import { ref } from "vue";
import { type Locale, t, tf } from "#shared/i18n/admin";
import type { OpenSetupState } from "#shared/schema";
import { Button, FeedbackNote, Field, getFieldDescribedBy, Icon } from "~/components/ui";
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

const authSecretInputRef = ref<HTMLInputElement | null>(null);

function onSecretToggle(event: Event) {
  const target = event.currentTarget as HTMLDetailsElement;
  secretDetailsOpen.value = target.open;
}

defineExpose({
  focusAuthSecret: () => authSecretInputRef.value?.focus(),
});
</script>

<template>
  <form class="grid gap-6 content-start min-w-0" novalidate @submit.prevent="emit('submit')">
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(props.locale, props.reuse ? "setupStepReconnect" : "setupStepLaunch") }}
      </h1>
      <p v-if="props.reuse" class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
        <input
          id="setup-review-base"
          :value="props.site.baseUrl"
          type="url"
          placeholder="https://blog.example.com"
          autocomplete="off"
          :required="!props.initialState.lockedByEnv.baseUrl"
          :disabled="props.initialState.lockedByEnv.baseUrl"
          :aria-invalid="props.baseUrlError ? 'true' : undefined"
          :aria-describedby="
            getFieldDescribedBy('setup-review-base', {
              hint: true,
              error: Boolean(props.baseUrlError),
            })
          "
          @input="
            emit('updateBaseUrl', ($event.target as HTMLInputElement).value);
            if (props.baseUrlError) emit('clearBaseUrlError');
          "
        >
      </Field>

      <div class="grid gap-4 content-start">
        <p
          v-if="props.initialState.lockedByEnv.authSecret"
          class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
        >
          <strong>AUTH_SECRET</strong> · {{ t(props.locale, "setupSecretSourceEnv") }}
        </p>

        <div
          v-else-if="props.requiresManualSecret"
          class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid gap-4 content-start"
        >
          <FeedbackNote tone="warning">
            {{ t(props.locale, "setupReviewTwoFactorNotice") }}
          </FeedbackNote>
          <Field
            label="AUTH_SECRET"
            html-for="setup-auth-secret"
            password-toggle
            required
            :hint="t(props.locale, 'setupSecretSourceManualRequired')"
            :error="props.authSecretError"
          >
            <input
              ref="authSecretInputRef"
              id="setup-auth-secret"
              v-model="authSecret"
              type="password"
              autocomplete="off"
              :spellcheck="false"
              required
              :aria-invalid="props.authSecretError ? 'true' : undefined"
              :aria-describedby="
                getFieldDescribedBy('setup-auth-secret', {
                  hint: true,
                  error: Boolean(props.authSecretError),
                })
              "
              @input="props.authSecretError && emit('clearAuthSecretError')"
            >
          </Field>
        </div>

        <template v-else>
          <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
          <details class="group/secret" :open="secretDetailsOpen" @toggle="onSecretToggle">
            <summary
              class="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] transition-colors duration-160 ease-ink"
            >
              <Icon
                :icon="ChevronRight"
                :size="14"
                class="transition-transform duration-160 ease-ink group-open/secret:rotate-90"
              />
              {{ t(props.locale, "setupReviewAuthSecretToggle") }}
            </summary>
            <div class="grid pt-2">
              <Field
                label="AUTH_SECRET"
                html-for="setup-auth-secret"
                password-toggle
                :hint="t(props.locale, 'setupReviewAuthSecretHint')"
                :error="props.authSecretError"
              >
                <input
                  ref="authSecretInputRef"
                  id="setup-auth-secret"
                  v-model="authSecret"
                  type="password"
                  autocomplete="off"
                  :spellcheck="false"
                  :aria-invalid="props.authSecretError ? 'true' : undefined"
                  :aria-describedby="
                    getFieldDescribedBy('setup-auth-secret', {
                      hint: true,
                      error: Boolean(props.authSecretError),
                    })
                  "
                  @input="props.authSecretError && emit('clearAuthSecretError')"
                >
              </Field>
            </div>
          </details>
        </template>
      </div>

      <div class="grid gap-3 p-3.5 sm:px-5 sm:py-4 bg-inset border border-hairline rounded-[2px]">
        <dl class="m-0 p-0 divide-y divide-hairline">
          <div
            class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
          >
            <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
            <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t(props.locale, "setupReviewSite") }}
            </dt>
            <dd class="m-0 wrap-anywhere">
              <strong>{{ props.services.database.existingSite.title || "Penria" }}</strong>
              <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(props.locale, "setupReviewSite") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                <strong>{{ props.site.name.trim() || "Penria" }}</strong>
                <div
                  v-if="props.site.tagline.trim()"
                  class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
                >
                  {{ props.site.tagline.trim() }}
                </div>
                <div class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                  {{ t(props.locale, props.site.defaultLocale === "en" ? "localeEn" : "localeZh") }}
                </div>
              </dd>
            </div>
            <div
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(props.locale, "setupReviewAdmin") }}
              </dt>
              <dd class="m-0 wrap-anywhere">
                {{ props.site.adminName.trim() }} · {{ props.site.email.trim() }}
              </dd>
            </div>
          </template>
        </dl>

        <details class="group/svc">
          <summary
            class="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink font-sans font-ui-medium text-[13px]/[1.5] transition-colors duration-160 ease-ink"
          >
            <Icon
              :icon="ChevronRight"
              :size="14"
              class="transition-transform duration-160 ease-ink group-open/svc:rotate-90"
            />
            <span>{{ t(props.locale, "setupServiceSummaryToggle") }}</span>
          </summary>
          <dl class="m-0 p-0 mt-2 divide-y divide-hairline">
            <div
              v-for="key in SERVICE_KEYS"
              :key="key"
              class="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] items-start gap-0.5 sm:gap-x-3.5 sm:gap-y-1.5 py-2 first:pt-0 last:pb-0"
            >
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
              <dt class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
                {{ t(props.locale, "setupReviewLocalMedia") }}
              </dt>
              <dd class="m-0 wrap-anywhere">/data/uploads</dd>
            </div>
          </dl>
        </details>
      </div>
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
