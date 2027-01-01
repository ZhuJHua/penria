<script setup lang="ts">
import { Copy } from "@lucide/vue";
import {
  Button,
  type ControlHandle,
  Field,
  FieldLine,
  FormGroup,
  Heading,
  Icon,
  PasswordInput,
  RadioGroup,
} from "@penria/ui";
import { computed, ref } from "vue";
import { type Locale, t } from "#shared/i18n/admin";
import { useToastStore } from "~/stores/toast";
import { copyToClipboard } from "~/utils/format";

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
const localeOptions = [
  { value: "zh-CN" as const, label: t("zh-CN", "localeZh"), description: t("en", "localeOther") },
  { value: "en" as const, label: t("en", "localeEn"), description: t("zh-CN", "localeOther") },
];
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
      <Heading :level="1" size="lg" id="setup-stage-title" tabindex="-1">
        {{ t(props.locale, "setupStepStart") }}
      </Heading>
      <p class="type-meta">
        {{ t(props.locale, "setupTokenDesc") }}
      </p>
    </div>

    <div class="grid gap-8 content-start">
      <FormGroup
        :legend="t(props.locale, 'setupLangHeading')"
        :description="t(props.locale, props.reuse ? 'setupLangHintReuse' : 'setupLangHintNew')"
      >
        <RadioGroup
          :model-value="props.locale"
          :options="localeOptions"
          variant="card"
          orientation="horizontal"
          :aria-label="t(props.locale, 'setupLangHeading')"
          @update:model-value="emit('selectLocale', $event)"
        />
      </FormGroup>

      <FormGroup :legend="t(props.locale, 'setupTokenField')">
        <FieldLine>
          <pre
            class="flex-[1_1_220px] min-w-0 max-w-full min-h-control px-2.5 py-[9px] m-0 border border-hairline rounded-control bg-inset text-ink whitespace-pre-wrap wrap-anywhere"
          ><code class="text-meta">{{ tokenCommand }}</code></pre>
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
