<script setup lang="ts">
import { Copy } from "@lucide/vue";
import {
  Button,
  Checkline,
  ConfirmDialog,
  Field,
  Heading,
  Icon,
  Input,
  SegmentedControl,
  Stamp,
  Surface,
} from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import { t, tf } from "#shared/i18n/admin";
import {
  DEFAULT_FONT_WEIGHTS,
  FONT_WEIGHT_KEYS,
  getSlotPreviewFontFamily,
  isSameSlotFont,
  normalizeManualFontFamily,
} from "#shared/lib/fonts";
import type { CustomFontsSettings, FontSlot, ManualFontSlotConfig } from "#shared/schema";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";

function resolveInitialInput(font: ManualFontSlotConfig | null): string {
  return font?.fontFamily ?? "";
}

const props = defineProps<{
  fonts: CustomFontsSettings;
}>();

const emit = defineEmits<{
  fontsUpdated: [fonts: CustomFontsSettings];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();
const slot = ref<FontSlot>("reading");
const applyToBoth = ref(false);

const manualInputBySlot = ref<Record<FontSlot, string>>({
  reading: resolveInitialInput(props.fonts.reading),
  ui: resolveInitialInput(props.fonts.ui),
});
const manualErrorBySlot = ref<Record<FontSlot, string>>({ reading: "", ui: "" });
const restoreTarget = ref<FontSlot | null>(null);

/** One write at a time: each response carries both slots, so a late one would undo the other. */
const pending = ref<"save" | "reuse" | "restore" | null>(null);

const otherSlot = computed<FontSlot>(() => (slot.value === "reading" ? "ui" : "reading"));
const activeFont = computed(() => props.fonts[slot.value]);
const otherFont = computed(() => props.fonts[otherSlot.value]);
const sharedAcrossSlots = computed(() => isSameSlotFont(activeFont.value, otherFont.value));

const busy = computed(() => pending.value !== null);
const manualError = computed(() => manualErrorBySlot.value[slot.value]);
const manualInput = computed(() => manualInputBySlot.value[slot.value]);
const normalizedDraft = computed(() => normalizeManualFontFamily(manualInput.value));

function isDirtyFor(target: FontSlot) {
  const raw = manualInputBySlot.value[target].trim();
  const saved = resolveInitialInput(props.fonts[target]);
  if (!raw && !saved) return false;
  return normalizeManualFontFamily(raw) !== saved;
}

const readingDirty = computed(() => isDirtyFor("reading"));
const uiDirty = computed(() => isDirtyFor("ui"));
const manualDirty = computed(() => isDirtyFor(slot.value));
const canSaveManual = computed(
  () =>
    Boolean(normalizedDraft.value) &&
    (manualDirty.value || (applyToBoth.value && !sharedAcrossSlots.value)),
);

watch(
  [readingDirty, uiDirty],
  ([rDirty, uDirty]) => {
    emit("dirtyChange", rDirty || uDirty);
  },
  { immediate: true },
);

const previewFamily = computed(() =>
  getSlotPreviewFontFamily(
    slot.value,
    activeFont.value,
    normalizedDraft.value ? manualInput.value : undefined,
  ),
);
const activeSlotLabel = computed(() =>
  t(locale.value, slot.value === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
);
const otherSlotLabel = computed(() =>
  t(locale.value, otherSlot.value === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
);

function syncSlotInputs(nextFonts: CustomFontsSettings, targets: FontSlot[]) {
  for (const target of targets) {
    manualInputBySlot.value[target] = resolveInitialInput(nextFonts[target]);
  }
}

const slotOptions = computed(() => [
  {
    value: "reading" as const,
    label: readingDirty.value
      ? `${t(locale.value, "fontsSlotReading")} *`
      : t(locale.value, "fontsSlotReading"),
  },
  {
    value: "ui" as const,
    label: uiDirty.value ? `${t(locale.value, "fontsSlotUi")} *` : t(locale.value, "fontsSlotUi"),
  },
]);

function handleManualInput(raw: string) {
  manualInputBySlot.value[slot.value] = raw;
  manualErrorBySlot.value[slot.value] = "";
}

function handleDiscardManual() {
  syncSlotInputs(props.fonts, [slot.value]);
  manualErrorBySlot.value[slot.value] = "";
}

async function handleSaveManual() {
  if (busy.value) return;
  const targetSlot = slot.value;
  const both = applyToBoth.value;
  const normalized = normalizeManualFontFamily(manualInputBySlot.value[targetSlot]);
  if (!normalized) {
    manualErrorBySlot.value[targetSlot] = t(locale.value, "fontsManualInvalid");
    return;
  }

  manualErrorBySlot.value[targetSlot] = "";
  pending.value = "save";
  try {
    const res = await adminApi.setManualFont(targetSlot, {
      fontFamily: normalized,
      applyToBoth: both,
    });
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, both ? ["reading", "ui"] : [targetSlot]);
    toast(t(locale.value, "fontsManualSaved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    manualErrorBySlot.value[targetSlot] =
      err instanceof AdminApiError ? err.message : t(locale.value, "fontsManualInvalid");
  } finally {
    pending.value = null;
  }
}

async function handleReuseFont(targetSlot: FontSlot, sourceSlot: FontSlot) {
  if (busy.value) return;
  pending.value = "reuse";
  manualErrorBySlot.value[targetSlot] = "";
  try {
    const res = await adminApi.reuseFont(targetSlot, sourceSlot);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot]);
    toast(
      tf(locale.value, "fontsReusedSuccess", {
        slot: t(locale.value, targetSlot === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
      }),
      "success",
    );
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    pending.value = null;
  }
}

async function handleRestoreDefault() {
  if (!restoreTarget.value || busy.value) return;
  const targetSlot = restoreTarget.value;
  pending.value = "restore";
  try {
    const res = await adminApi.deleteFont(targetSlot);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot]);
    manualErrorBySlot.value[targetSlot] = "";
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    restoreTarget.value = null;
    pending.value = null;
  }
}
</script>

<template>
  <section
    id="typography-fonts"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-theme ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-fonts-heading"
  >
    <Heading :level="2" id="settings-fonts-heading" class="mb-3">
      {{ t(locale, "settingsGroupFonts") }}
    </Heading>

    <div class="grid gap-4 content-start">
      <p class="type-meta">
        {{ t(locale, "fontsIntro") }}
      </p>

      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <SegmentedControl
          :label="t(locale, 'fontsRoleLabel')"
          v-model="slot"
          :options="slotOptions"
        />
      </div>

      <Surface>
        <span class="type-meta">
          {{ t(locale, "fontsCurrentActive") }} · {{ activeSlotLabel }}
        </span>

        <template v-if="activeFont">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <strong class="wrap-anywhere">{{ activeFont.fontFamily }}</strong>
            <Stamp tone="info">
              {{ t(locale, "fontsManualBadge") }}
            </Stamp>
            <Stamp v-if="sharedAcrossSlots" tone="success">
              {{ t(locale, "fontsSharedAcrossSlots") }}
            </Stamp>
          </div>

          <p class="type-meta">
            {{ t(locale, "fontsManualActiveNote") }}
          </p>

          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              v-if="!sharedAcrossSlots"
              :disabled="busy"
              @click="handleReuseFont(otherSlot, slot)"
            >
              <Icon :icon="Copy" :size="15" />
              <span>{{ tf(locale, "fontsApplyToOtherSlot", { slot: otherSlotLabel }) }}</span>
            </Button>
            <Button tone="error" :disabled="busy" @click="restoreTarget = slot">
              {{ t(locale, "fontsRestoreDefault") }}
            </Button>
          </div>
        </template>

        <div v-else class="flex flex-wrap items-center gap-2 min-w-0">
          <strong>{{ t(locale, "fontsSourceDefault") }}</strong>
          <span class="type-meta">
            {{
              slot === "reading"
                ? t(locale, "fontsDefaultReadingStack")
                : t(locale, "fontsDefaultUiStack")
            }}
          </span>
        </div>
      </Surface>

      <div class="border-t border-hairline pt-3 grid gap-4 content-start">
        <Field
          :label="`${t(locale, 'fontsManualLabel')} · ${t(locale, 'fontsApplyToSlot')}`"
          :html-for="`font-manual-${slot}`"
          :hint="t(locale, 'fontsManualHint')"
          :hint-id="`font-manual-${slot}-hint`"
          :error="manualError || undefined"
          :error-id="`font-manual-${slot}-error`"
        >
          <Input
            :id="`font-manual-${slot}`"
            type="text"
            maxlength="200"
            autocomplete="off"
            :spellcheck="false"
            :disabled="busy"
            :model-value="manualInput"
            :placeholder="
              slot === 'reading'
                ? t(locale, 'fontsManualPlaceholderReading')
                : t(locale, 'fontsManualPlaceholderUi')
            "
            @update:model-value="handleManualInput"
            @keydown.enter.prevent="canSaveManual && handleSaveManual()"
          />
        </Field>
        <Checkline
          :id="`font-manual-apply-both-${slot}`"
          v-model="applyToBoth"
          :disabled="busy"
          :label="t(locale, 'fontsApplyToBoth')"
        />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="primary"
            :disabled="busy || !canSaveManual"
            @click="handleSaveManual"
          >
            {{ pending === "save" ? t(locale, "saving") : t(locale, "fontsManualSave") }}
          </Button>
          <Button v-if="manualDirty" type="button" :disabled="busy" @click="handleDiscardManual">
            {{ t(locale, "discardChanges") }}
          </Button>
          <Button
            v-if="otherFont && !sharedAcrossSlots"
            type="button"
            :disabled="busy"
            @click="handleReuseFont(slot, otherSlot)"
          >
            <Icon :icon="Copy" :size="15" />
            <span>
              {{
                tf(locale, "fontsReuseOtherSlot", {
                  slot: otherSlotLabel,
                  name: otherFont.fontFamily,
                })
              }}
            </span>
          </Button>
        </div>
      </div>

      <div class="border-t border-hairline pt-3 grid gap-4 content-start">
        <p class="type-meta">
          {{ t(locale, "fontsSpecimenVariableTitle") }}
        </p>

        <div
          class="grid grid-cols-2 md:grid-cols-5 border-y border-hairline"
          :style="{ '--preview-font': previewFamily }"
        >
          <div
            v-for="key in FONT_WEIGHT_KEYS"
            :key="key"
            class="min-w-0 grid content-start gap-2 px-3 py-2.5 md:p-2.5 even:border-l even:border-hairline md:even:border-l-0 md:[&:nth-child(n+2)]:border-l md:[&:nth-child(n+2)]:border-hairline [&:nth-child(n+3)]:border-t [&:nth-child(n+3)]:border-hairline md:[&:nth-child(n+3)]:border-t-0"
          >
            <span
              class="font-sans font-ui-medium text-meta/[1.5] tabular-nums text-metadata [&>span]:block [&>span]:wrap-anywhere"
            >
              <span>{{ t(locale, `fontWeight_${key}`) }}</span>
              <span>{{ DEFAULT_FONT_WEIGHTS[key] }}</span>
            </span>
            <p
              class="text-interface md:text-body leading-[1.45] wrap-anywhere [font-family:var(--preview-font)] [font-weight:var(--sample-weight)] [font-synthesis:weight_style] [&>span]:block"
              :style="{ '--sample-weight': String(DEFAULT_FONT_WEIGHTS[key]) }"
            >
              <span>{{ t(locale, "fontsSpecimenZh") }}</span>
              <span>{{ t(locale, "fontsSpecimenEn") }}</span>
            </p>
          </div>
        </div>
      </div>
    </div>

    <ConfirmDialog
      :open="restoreTarget !== null"
      :title="t(locale, 'fontsRestoreDefault')"
      :message="t(locale, 'fontsRestoreManualConfirm')"
      :confirm-label="t(locale, 'fontsRestoreDefault')"
      destructive
      :busy="pending === 'restore'"
      @close="restoreTarget = null"
      @confirm="handleRestoreDefault"
    />
  </section>
</template>
