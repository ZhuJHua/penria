<script setup lang="ts">
import { Copy } from "@lucide/vue";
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
import {
  Button,
  Checkline,
  ConfirmDialog,
  Field,
  getFieldDescribedBy,
  Icon,
  SegmentedControl,
  SemanticStamp,
} from "~/components/ui";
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
const savingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const removingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const reusing = ref(false);
const restoreTarget = ref<FontSlot | null>(null);

const busySlot: Record<FontSlot, boolean> = { reading: false, ui: false };
const slotReqSeq: Record<FontSlot, number> = { reading: 0, ui: 0 };

const otherSlot = computed<FontSlot>(() => (slot.value === "reading" ? "ui" : "reading"));
const activeFont = computed(() => props.fonts[slot.value]);
const otherFont = computed(() => props.fonts[otherSlot.value]);
const sharedAcrossSlots = computed(() => isSameSlotFont(activeFont.value, otherFont.value));

const saving = computed(() => savingBySlot.value[slot.value]);
const removing = computed(() => removingBySlot.value[slot.value]);
const anyBusy = computed(
  () =>
    reusing.value ||
    savingBySlot.value.reading ||
    savingBySlot.value.ui ||
    removingBySlot.value.reading ||
    removingBySlot.value.ui,
);
const slotBusy = computed(() => reusing.value || saving.value || removing.value);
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
  const nextManual = { ...manualInputBySlot.value };
  for (const target of targets) {
    nextManual[target] = resolveInitialInput(nextFonts[target]);
  }
  manualInputBySlot.value = nextManual;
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
  const targetSlot = slot.value;
  manualInputBySlot.value = { ...manualInputBySlot.value, [targetSlot]: raw };
  if (manualErrorBySlot.value[targetSlot]) {
    manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
  }
}

function handleDiscardManual() {
  const targetSlot = slot.value;
  manualInputBySlot.value = {
    ...manualInputBySlot.value,
    [targetSlot]: resolveInitialInput(props.fonts[targetSlot]),
  };
  manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
}

async function handleSaveManual() {
  const targetSlot = slot.value;
  const both = applyToBoth.value;
  if (busySlot[targetSlot] || (both && busySlot[otherSlot.value]) || reusing.value) return;

  const normalized = normalizeManualFontFamily(manualInputBySlot.value[targetSlot]);
  if (!normalized) {
    manualErrorBySlot.value = {
      ...manualErrorBySlot.value,
      [targetSlot]: t(locale.value, "fontsManualInvalid"),
    };
    return;
  }

  manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
  const affectedSlots: FontSlot[] = both ? ["reading", "ui"] : [targetSlot];
  for (const s of affectedSlots) {
    busySlot[s] = true;
    slotReqSeq[s] += 1;
  }
  const seq = slotReqSeq[targetSlot];
  savingBySlot.value = {
    ...savingBySlot.value,
    ...(both ? { reading: true, ui: true } : { [targetSlot]: true }),
  };
  try {
    const res = await adminApi.setManualFont(targetSlot, {
      fontFamily: normalized,
      applyToBoth: both,
    });
    if (seq !== slotReqSeq[targetSlot]) return;
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, affectedSlots);
    toast(t(locale.value, "fontsManualSaved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    if (seq === slotReqSeq[targetSlot]) {
      manualErrorBySlot.value = {
        ...manualErrorBySlot.value,
        [targetSlot]:
          err instanceof AdminApiError ? err.message : t(locale.value, "fontsManualInvalid"),
      };
    }
  } finally {
    for (const s of affectedSlots) busySlot[s] = false;
    if (seq === slotReqSeq[targetSlot]) {
      savingBySlot.value = {
        ...savingBySlot.value,
        ...(both ? { reading: false, ui: false } : { [targetSlot]: false }),
      };
    }
  }
}

async function handleReuseFont(targetSlot: FontSlot, sourceSlot: FontSlot) {
  if (!props.fonts[sourceSlot] || busySlot.reading || busySlot.ui || reusing.value) return;
  reusing.value = true;
  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
  try {
    const res = await adminApi.reuseFont(targetSlot, sourceSlot);
    if (seq !== slotReqSeq[targetSlot]) return;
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
    busySlot[targetSlot] = false;
    reusing.value = false;
  }
}

async function handleRestoreDefault() {
  if (!restoreTarget.value || busySlot[restoreTarget.value]) return;
  const targetSlot = restoreTarget.value;

  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  removingBySlot.value = { ...removingBySlot.value, [targetSlot]: true };
  try {
    const res = await adminApi.deleteFont(targetSlot);
    if (seq !== slotReqSeq[targetSlot]) return;
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot]);
    manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
    restoreTarget.value = null;
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    restoreTarget.value = null;
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
  } finally {
    busySlot[targetSlot] = false;
    removingBySlot.value = { ...removingBySlot.value, [targetSlot]: false };
  }
}
</script>

<template>
  <section
    id="typography-fonts"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-180 ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-fonts-heading"
  >
    <h2
      id="settings-fonts-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupFonts") }}
    </h2>

    <div class="grid gap-4 content-start">
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(locale, "fontsIntro") }}
      </p>

      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <SegmentedControl
          group-id="font-slot"
          :label="t(locale, 'fontsRoleLabel')"
          v-model="slot"
          :options="slotOptions"
        />
      </div>

      <div
        class="bg-inset border border-hairline rounded-[2px] px-4 py-3.5 grid gap-4 content-start"
      >
        <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{ t(locale, "fontsCurrentActive") }} · {{ activeSlotLabel }}
        </span>

        <template v-if="activeFont">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <strong class="wrap-anywhere">{{ activeFont.fontFamily }}</strong>
            <SemanticStamp tone="info">
              {{ t(locale, "fontsManualBadge") }}
            </SemanticStamp>
            <SemanticStamp v-if="sharedAcrossSlots" tone="success">
              {{ t(locale, "fontsSharedAcrossSlots") }}
            </SemanticStamp>
          </div>

          <p class="text-[13px]/[1.65] font-sans text-metadata">
            {{ t(locale, "fontsManualActiveNote") }}
          </p>

          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              v-if="!sharedAcrossSlots"
              :disabled="anyBusy"
              @click="handleReuseFont(otherSlot, slot)"
            >
              <Icon :icon="Copy" :size="15" />
              <span>{{ tf(locale, "fontsApplyToOtherSlot", { slot: otherSlotLabel }) }}</span>
            </Button>
            <Button tone="error" :disabled="slotBusy" @click="restoreTarget = slot">
              {{ t(locale, "fontsRestoreDefault") }}
            </Button>
          </div>
        </template>

        <div v-else class="flex flex-wrap items-center gap-2 min-w-0">
          <strong>{{ t(locale, "fontsSourceDefault") }}</strong>
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{
              slot === "reading"
                ? t(locale, "fontsDefaultReadingStack")
                : t(locale, "fontsDefaultUiStack")
            }}
          </span>
        </div>
      </div>

      <div class="border-t border-hairline pt-3 grid gap-4 content-start">
        <Field
          :label="`${t(locale, 'fontsManualLabel')} · ${t(locale, 'fontsApplyToSlot')}`"
          :html-for="`font-manual-${slot}`"
          :hint="t(locale, 'fontsManualHint')"
          :hint-id="`font-manual-${slot}-hint`"
          :error="manualError || undefined"
          :error-id="`font-manual-${slot}-error`"
        >
          <input
            :id="`font-manual-${slot}`"
            type="text"
            maxlength="200"
            autocomplete="off"
            spellcheck="false"
            :disabled="slotBusy || (applyToBoth && anyBusy)"
            :value="manualInput"
            :placeholder="
              slot === 'reading'
                ? t(locale, 'fontsManualPlaceholderReading')
                : t(locale, 'fontsManualPlaceholderUi')
            "
            :aria-describedby="
              getFieldDescribedBy(`font-manual-${slot}`, {
                hint: true,
                error: Boolean(manualError),
              })
            "
            @input="handleManualInput(($event.target as HTMLInputElement).value)"
            @keydown.enter.prevent="canSaveManual && handleSaveManual()"
          >
        </Field>
        <Checkline
          :id="`font-manual-apply-both-${slot}`"
          v-model="applyToBoth"
          :disabled="anyBusy"
          :label="t(locale, 'fontsApplyToBoth')"
        />
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="primary"
            :disabled="slotBusy || (applyToBoth && anyBusy) || !canSaveManual"
            @click="handleSaveManual"
          >
            {{ saving ? t(locale, "saving") : t(locale, "fontsManualSave") }}
          </Button>
          <Button
            v-if="manualDirty"
            type="button"
            :disabled="slotBusy"
            @click="handleDiscardManual"
          >
            {{ t(locale, "discardChanges") }}
          </Button>
          <Button
            v-if="otherFont && !sharedAcrossSlots"
            type="button"
            :disabled="anyBusy"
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
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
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
              class="font-sans font-ui-medium text-[13px]/[1.5] tabular-nums text-metadata [&>span]:block [&>span]:wrap-anywhere"
            >
              <span>{{ t(locale, `fontWeight_${key}`) }}</span>
              <span>{{ DEFAULT_FONT_WEIGHTS[key] }}</span>
            </span>
            <p
              class="text-[15px] md:text-[17px] leading-[1.45] wrap-anywhere [font-family:var(--preview-font)] [font-weight:var(--sample-weight)] [font-synthesis:weight_style] [&>span]:block"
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
      :busy="restoreTarget !== null && removingBySlot[restoreTarget]"
      @close="restoreTarget = null"
      @confirm="handleRestoreDefault"
    />
  </section>
</template>
