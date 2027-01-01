<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { computed, ref } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import {
  Button,
  type ControlHandle,
  Field,
  FieldLine,
  FormGroup,
  Icon,
  PasswordInput,
} from "~/components/ui";
import { useToastStore } from "~/stores/toast";
import { copyToClipboard } from "../format";

const props = defineProps<{
  locale: Locale;
  reuse: boolean;
  tokenHintPath: string;
  verifiedToken: string;
  tokenBusy: boolean;
  tokenError: string | null;
}>();

const tokenInput = defineModel<string>("tokenInput", { required: true });

const emit = defineEmits<{
  selectLocale: [locale: Locale];
  clearTokenError: [];
  submit: [];
}>();

const { toast } = useToastStore();
const tokenInputRef = ref<ControlHandle<HTMLInputElement> | null>(null);
const tokenCommand = computed(() => `cat ${props.tokenHintPath}`);

async function copyTokenCommand() {
  const ok = await copyToClipboard(tokenCommand.value);
  toast(ok ? t(props.locale, "copied") : t(props.locale, "copyFailed"), ok ? "success" : "warning");
}

defineExpose({
  focusToken: () => tokenInputRef.value?.focus(),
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
        {{ t(props.locale, "setupStepStart") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(props.locale, "setupTokenDesc") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <FormGroup
        :legend="t(props.locale, 'setupLangHeading')"
        :description="t(props.locale, props.reuse ? 'setupLangHintReuse' : 'setupLangHintNew')"
      >
        <div class="grid grid-cols-2 gap-3">
          <Button
            class="grid gap-0.5 content-center justify-items-start text-start min-h-0 h-auto px-3.5 py-3 bg-paper text-secondary font-ui-regular tracking-normal hover:not-disabled:bg-paper hover:not-disabled:border-secondary hover:not-disabled:text-ink aria-[pressed=true]:bg-inset aria-[pressed=true]:border-ink aria-[pressed=true]:text-ink"
            :aria-pressed="props.locale === 'zh-CN'"
            @click="emit('selectLocale', 'zh-CN')"
          >
            <strong class="font-sans font-ui-semibold text-[15px]/[1.4]">
              {{ t("zh-CN", "localeZh") }}
            </strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t("en", "localeOther") }}
            </span>
          </Button>
          <Button
            class="grid gap-0.5 content-center justify-items-start text-start min-h-0 h-auto px-3.5 py-3 bg-paper text-secondary font-ui-regular tracking-normal hover:not-disabled:bg-paper hover:not-disabled:border-secondary hover:not-disabled:text-ink aria-[pressed=true]:bg-inset aria-[pressed=true]:border-ink aria-[pressed=true]:text-ink"
            :aria-pressed="props.locale === 'en'"
            @click="emit('selectLocale', 'en')"
          >
            <strong class="font-sans font-ui-semibold text-[15px]/[1.4]">
              {{ t("en", "localeEn") }}
            </strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ t("zh-CN", "localeOther") }}
            </span>
          </Button>
        </div>
      </FormGroup>

      <FormGroup :legend="t(props.locale, 'setupTokenField')">
        <FieldLine>
          <pre
            class="flex-[1_1_220px] min-w-0 max-w-full min-h-[42px] px-2.5 py-[9px] m-0 border border-hairline rounded-control bg-inset text-ink whitespace-pre-wrap wrap-anywhere"
          ><code class="text-[13px]">{{ tokenCommand }}</code></pre>
          <Button @click="copyTokenCommand">
            <Icon :icon="Copy" :size="14" />
            {{ t(props.locale, "setupTokenCopyCmd") }}
          </Button>
        </FieldLine>

        <Field
          :label="t(props.locale, 'setupTokenField')"
          html-for="setup-token"
          required
          :hint="props.verifiedToken ? t(props.locale, 'setupTokenVerifiedHint') : undefined"
          :error="props.tokenError"
        >
          <PasswordInput
            ref="tokenInputRef"
            id="setup-token"
            v-model="tokenInput"
            autocomplete="off"
            :spellcheck="false"
            :placeholder="t(props.locale, 'setupTokenPlaceholder')"
            :show-label="t(props.locale, 'setupTokenShow')"
            :hide-label="t(props.locale, 'setupTokenHide')"
            :disabled="props.tokenBusy"
            @input="props.tokenError && emit('clearTokenError')"
          />
        </Field>
      </FormGroup>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button type="submit" variant="primary" :disabled="props.tokenBusy">
        {{
          props.tokenBusy
            ? t(props.locale, "setupBtnVerifying")
            : t(props.locale, "setupBtnVerifyContinue")
        }}
      </Button>
    </div>
  </form>
</template>
