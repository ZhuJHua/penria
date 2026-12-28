<script setup lang="ts">
import { ChevronRight, Copy, Upload } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, ref, watch } from "vue";
import { t, tf } from "#shared/i18n/admin";
import {
  DEFAULT_FONT_WEIGHTS,
  FONT_WEIGHT_KEYS,
  getActiveFontWeights,
  getFontDisplayName,
  getSlotPreviewFontFamily,
  isManualFont,
  isSameSlotFont,
  isStandardFontWeightMap,
  isUploadedFont,
  normalizeManualFontFamily,
} from "#shared/lib/fonts";
import type {
  CustomFontSlotConfig,
  CustomFontsSettings,
  FontSlot,
  FontWeightMap,
} from "#shared/schema";
import {
  Button,
  Checkline,
  ConfirmDialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SegmentedControl,
  SemanticStamp,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { formatByteSize } from "./format";

const MAX_FONT_BYTES = 32 * 1024 * 1024;
const ALLOWED_FONT_EXT = /\.(ttf|otf|woff2)$/i;

type WeightStrings = Record<keyof FontWeightMap, string>;
type FontConfigMode = "upload" | "manual";

function resolveInitialWeights(font: CustomFontSlotConfig | null): FontWeightMap {
  return { ...(getActiveFontWeights(font) ?? DEFAULT_FONT_WEIGHTS) };
}

function resolveInitialManualInput(font: CustomFontSlotConfig | null): string {
  return isManualFont(font) ? font.fontFamily : "";
}

function resolveInitialMode(font: CustomFontSlotConfig | null): FontConfigMode {
  return isManualFont(font) ? "manual" : "upload";
}

function clampWeight(value: number, range: readonly [number, number] | null): number {
  const min = range?.[0] ?? 1;
  const max = range?.[1] ?? 1000;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sameWeights(a: FontWeightMap, b: FontWeightMap | null | undefined): boolean {
  if (!b) return false;
  return FONT_WEIGHT_KEYS.every((key) => a[key] === b[key]);
}

function weightsToStrings(weights: FontWeightMap): WeightStrings {
  return {
    light: String(weights.light),
    regular: String(weights.regular),
    medium: String(weights.medium),
    semibold: String(weights.semibold),
    bold: String(weights.bold),
  };
}

function parseWeightMap(
  inputs: WeightStrings,
  fallback: FontWeightMap,
  range: readonly [number, number] | null,
): FontWeightMap {
  const resolve = (key: keyof FontWeightMap) => {
    const parsed = Number.parseInt(inputs[key].trim(), 10);
    return Number.isNaN(parsed) ? fallback[key] : clampWeight(parsed, range);
  };
  return {
    light: resolve("light"),
    regular: resolve("regular"),
    medium: resolve("medium"),
    semibold: resolve("semibold"),
    bold: resolve("bold"),
  };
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

const modeBySlot = ref<Record<FontSlot, FontConfigMode>>({
  reading: resolveInitialMode(props.fonts.reading),
  ui: resolveInitialMode(props.fonts.ui),
});
const manualInputBySlot = ref<Record<FontSlot, string>>({
  reading: resolveInitialManualInput(props.fonts.reading),
  ui: resolveInitialManualInput(props.fonts.ui),
});
const manualErrorBySlot = ref<Record<FontSlot, string>>({ reading: "", ui: "" });
const savingManualBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });

const weightInputsBySlot = ref<Record<FontSlot, WeightStrings>>({
  reading: weightsToStrings(resolveInitialWeights(props.fonts.reading)),
  ui: weightsToStrings(resolveInitialWeights(props.fonts.ui)),
});
const uploadingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const savingWeightsBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const removingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const reusing = ref(false);
const weightConflicts = ref<Partial<Record<FontSlot, boolean>>>({});
const restoreTarget = ref<{ slot: FontSlot; bundleId?: string; isManual: boolean } | null>(null);
const uploadErrorBySlot = ref<Record<FontSlot, string>>({ reading: "", ui: "" });
const fileInputRef = ref<HTMLInputElement | null>(null);

const busySlot: Record<FontSlot, boolean> = { reading: false, ui: false };
const slotReqSeq: Record<FontSlot, number> = { reading: 0, ui: 0 };

const otherSlot = computed<FontSlot>(() => (slot.value === "reading" ? "ui" : "reading"));
const activeFont = computed(() => props.fonts[slot.value]);
const activeUploadedFont = computed(() =>
  isUploadedFont(activeFont.value) ? activeFont.value : null,
);
const activeManualFont = computed(() => (isManualFont(activeFont.value) ? activeFont.value : null));
const otherFont = computed(() => props.fonts[otherSlot.value]);
const sharedAcrossSlots = computed(() => isSameSlotFont(activeFont.value, otherFont.value));

const currentMode = computed(() => modeBySlot.value[slot.value]);
const uploading = computed(() => uploadingBySlot.value[slot.value]);
const savingManual = computed(() => savingManualBySlot.value[slot.value]);
const savingWeights = computed(() => savingWeightsBySlot.value[slot.value]);
const removing = computed(() => removingBySlot.value[slot.value]);
const anyBusy = computed(
  () =>
    reusing.value ||
    uploadingBySlot.value.reading ||
    uploadingBySlot.value.ui ||
    savingManualBySlot.value.reading ||
    savingManualBySlot.value.ui ||
    savingWeightsBySlot.value.reading ||
    savingWeightsBySlot.value.ui ||
    removingBySlot.value.reading ||
    removingBySlot.value.ui,
);
const slotBusy = computed(
  () =>
    reusing.value || uploading.value || savingManual.value || savingWeights.value || removing.value,
);
const uploadError = computed(() => uploadErrorBySlot.value[slot.value]);
const manualError = computed(() => manualErrorBySlot.value[slot.value]);
const manualInput = computed(() => manualInputBySlot.value[slot.value]);
const normalizedManualDraft = computed(() => normalizeManualFontFamily(manualInput.value));

function getDraftWeightsFor(target: FontSlot) {
  const f = props.fonts[target];
  return parseWeightMap(
    weightInputsBySlot.value[target],
    resolveInitialWeights(f),
    isUploadedFont(f) ? f.weightRange : null,
  );
}

function isWeightsDirtyFor(target: FontSlot) {
  const f = props.fonts[target];
  if (!isUploadedFont(f) || !f.isVariable) return false;
  return !sameWeights(getDraftWeightsFor(target), getActiveFontWeights(f));
}

function isManualDirtyFor(target: FontSlot) {
  const raw = manualInputBySlot.value[target].trim();
  const saved = resolveInitialManualInput(props.fonts[target]);
  if (!raw && !saved) return false;
  return normalizeManualFontFamily(raw) !== saved;
}

const readingDirty = computed(() => isWeightsDirtyFor("reading") || isManualDirtyFor("reading"));
const uiDirty = computed(() => isWeightsDirtyFor("ui") || isManualDirtyFor("ui"));
const weightsDirty = computed(() => isWeightsDirtyFor(slot.value));
const manualDirty = computed(() => isManualDirtyFor(slot.value));
const canSaveManual = computed(
  () =>
    Boolean(normalizedManualDraft.value) &&
    (manualDirty.value || (applyToBoth.value && !sharedAcrossSlots.value)),
);

watch(
  [readingDirty, uiDirty],
  ([rDirty, uDirty]) => {
    emit("dirtyChange", rDirty || uDirty);
  },
  { immediate: true },
);

const draftWeights = computed(() => getDraftWeightsFor(slot.value));
const weightsAtDefault = computed(() =>
  Boolean(
    activeUploadedFont.value?.isVariable &&
      sameWeights(draftWeights.value, activeUploadedFont.value.defaultWeights),
  ),
);
const minWeight = computed(() => activeUploadedFont.value?.weightRange?.[0] ?? 100);
const maxWeight = computed(() => activeUploadedFont.value?.weightRange?.[1] ?? 900);
const previewingManualDraft = computed(
  () => currentMode.value === "manual" && Boolean(normalizedManualDraft.value),
);
const previewFamily = computed(() =>
  getSlotPreviewFontFamily(
    slot.value,
    activeFont.value,
    previewingManualDraft.value ? manualInput.value : undefined,
  ),
);
const showStaticSpecimen = computed(
  () =>
    !previewingManualDraft.value &&
    Boolean(activeUploadedFont.value && !activeUploadedFont.value.isVariable),
);
const activeSlotLabel = computed(() =>
  t(locale.value, slot.value === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
);
const otherSlotLabel = computed(() =>
  t(locale.value, otherSlot.value === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
);

function syncSlotInputs(nextFonts: CustomFontsSettings, targets: FontSlot[], syncMode = false) {
  const nextWeights = { ...weightInputsBySlot.value };
  const nextManual = { ...manualInputBySlot.value };
  const nextMode = { ...modeBySlot.value };
  for (const target of targets) {
    nextWeights[target] = weightsToStrings(resolveInitialWeights(nextFonts[target]));
    nextManual[target] = resolveInitialManualInput(nextFonts[target]);
    if (syncMode) {
      nextMode[target] = resolveInitialMode(nextFonts[target]);
    }
  }
  weightInputsBySlot.value = nextWeights;
  manualInputBySlot.value = nextManual;
  if (syncMode) {
    modeBySlot.value = nextMode;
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

const modeOptions = computed(() => [
  { value: "upload" as const, label: t(locale.value, "fontsModeUpload") },
  { value: "manual" as const, label: t(locale.value, "fontsModeManual") },
]);

function setCurrentMode(mode: FontConfigMode) {
  modeBySlot.value = { ...modeBySlot.value, [slot.value]: mode };
}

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
    [targetSlot]: resolveInitialManualInput(props.fonts[targetSlot]),
  };
  manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
}

function setWeightConflict(target: FontSlot, conflict: boolean) {
  weightConflicts.value = { ...weightConflicts.value, [target]: conflict };
}

async function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  const targetSlot = slot.value;
  const both = applyToBoth.value;
  if (busySlot[targetSlot] || (both && busySlot[otherSlot.value]) || reusing.value) return;
  uploadErrorBySlot.value = { ...uploadErrorBySlot.value, [targetSlot]: "" };

  if (!ALLOWED_FONT_EXT.test(file.name)) {
    uploadErrorBySlot.value = {
      ...uploadErrorBySlot.value,
      [targetSlot]: t(locale.value, "fontsUploadError"),
    };
    return;
  }
  if (file.size > MAX_FONT_BYTES) {
    uploadErrorBySlot.value = {
      ...uploadErrorBySlot.value,
      [targetSlot]: t(locale.value, "fontsFileTooLarge"),
    };
    return;
  }

  const affectedSlots: FontSlot[] = both ? ["reading", "ui"] : [targetSlot];
  for (const s of affectedSlots) {
    busySlot[s] = true;
    slotReqSeq[s] += 1;
  }
  const seq = slotReqSeq[targetSlot];
  uploadingBySlot.value = {
    ...uploadingBySlot.value,
    ...(both ? { reading: true, ui: true } : { [targetSlot]: true }),
  };
  try {
    const res = await adminApi.uploadFont(targetSlot, file, { applyToBoth: both });
    if (seq !== slotReqSeq[targetSlot]) return;
    for (const s of affectedSlots) setWeightConflict(s, false);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, affectedSlots, true);
    if (res.font.isVariable && res.font.weightRange) {
      toast(
        tf(locale.value, "fontsUploadVariableSuccess", {
          min: res.font.weightRange[0],
          max: res.font.weightRange[1],
        }),
        "success",
      );
    } else {
      toast(t(locale.value, "fontsUploadStaticSuccess"), "success");
    }
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    if (seq === slotReqSeq[targetSlot]) {
      uploadErrorBySlot.value = {
        ...uploadErrorBySlot.value,
        [targetSlot]:
          err instanceof AdminApiError ? err.message : t(locale.value, "fontsUploadError"),
      };
    }
  } finally {
    for (const s of affectedSlots) busySlot[s] = false;
    if (seq === slotReqSeq[targetSlot]) {
      uploadingBySlot.value = {
        ...uploadingBySlot.value,
        ...(both ? { reading: false, ui: false } : { [targetSlot]: false }),
      };
    }
  }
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
  savingManualBySlot.value = {
    ...savingManualBySlot.value,
    ...(both ? { reading: true, ui: true } : { [targetSlot]: true }),
  };
  try {
    const res = await adminApi.setManualFont(targetSlot, {
      fontFamily: normalized,
      applyToBoth: both,
    });
    if (seq !== slotReqSeq[targetSlot]) return;
    for (const s of affectedSlots) setWeightConflict(s, false);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, affectedSlots, true);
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
      savingManualBySlot.value = {
        ...savingManualBySlot.value,
        ...(both ? { reading: false, ui: false } : { [targetSlot]: false }),
      };
    }
  }
}

async function handleReuseFont(targetSlot: FontSlot, sourceSlot: FontSlot) {
  const sourceFont = props.fonts[sourceSlot];
  if (!sourceFont || busySlot.reading || busySlot.ui || reusing.value) return;
  reusing.value = true;
  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  uploadErrorBySlot.value = { ...uploadErrorBySlot.value, [targetSlot]: "" };
  manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
  try {
    const expectedBundleId = isUploadedFont(sourceFont) ? sourceFont.bundleId : undefined;
    const res = await adminApi.reuseFont(targetSlot, sourceSlot, expectedBundleId);
    if (seq !== slotReqSeq[targetSlot]) return;
    setWeightConflict(targetSlot, false);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot], true);
    toast(
      tf(locale.value, "fontsReusedSuccess", {
        slot: t(locale.value, targetSlot === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
      }),
      "success",
    );
  } catch (err) {
    handleFontError(err, targetSlot);
  } finally {
    busySlot[targetSlot] = false;
    reusing.value = false;
  }
}

function handleWeightInput(key: keyof FontWeightMap, raw: string) {
  const targetSlot = slot.value;
  weightInputsBySlot.value = {
    ...weightInputsBySlot.value,
    [targetSlot]: { ...weightInputsBySlot.value[targetSlot], [key]: raw },
  };
}

function handleWeightBlur(key: keyof FontWeightMap) {
  const targetSlot = slot.value;
  const clamped = getDraftWeightsFor(targetSlot)[key];
  weightInputsBySlot.value = {
    ...weightInputsBySlot.value,
    [targetSlot]: { ...weightInputsBySlot.value[targetSlot], [key]: String(clamped) },
  };
}

function handleDiscardWeights() {
  const targetSlot = slot.value;
  setWeightConflict(targetSlot, false);
  weightInputsBySlot.value = {
    ...weightInputsBySlot.value,
    [targetSlot]: weightsToStrings(resolveInitialWeights(props.fonts[targetSlot])),
  };
}

function handleFontError(err: unknown, targetSlot: FontSlot) {
  if (err instanceof AdminApiError && err.code === "font_bundle_conflict") {
    setWeightConflict(targetSlot, true);
    emit("fontsUpdated", {
      ...props.fonts,
      [targetSlot]: err.details!.currentFont as CustomFontSlotConfig | null,
    });
    return;
  }
  if (err instanceof AdminApiError && err.status === 401) {
    emit("unauthorized");
    return;
  }
  toast(err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric"), "error");
}

async function handleUpdateWeights(reset: boolean) {
  const targetSlot = slot.value;
  const targetFont = props.fonts[targetSlot];
  if (!isUploadedFont(targetFont) || !targetFont.isVariable || busySlot[targetSlot]) return;
  const targetBundleId = targetFont.bundleId;

  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  savingWeightsBySlot.value = { ...savingWeightsBySlot.value, [targetSlot]: true };
  try {
    const res = await adminApi.updateFontWeights(targetSlot, {
      expectedBundleId: targetBundleId,
      ...(reset ? { resetToDefaults: true } : { weights: getDraftWeightsFor(targetSlot) }),
    });
    const currentAfter = props.fonts[targetSlot];
    if (
      seq !== slotReqSeq[targetSlot] ||
      !isUploadedFont(currentAfter) ||
      currentAfter.bundleId !== targetBundleId ||
      res.font.bundleId !== targetBundleId
    ) {
      return;
    }
    setWeightConflict(targetSlot, false);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot]);
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    handleFontError(err, targetSlot);
  } finally {
    busySlot[targetSlot] = false;
    if (seq === slotReqSeq[targetSlot]) {
      savingWeightsBySlot.value = { ...savingWeightsBySlot.value, [targetSlot]: false };
    }
  }
}

async function handleRestoreDefault() {
  if (!restoreTarget.value || busySlot[restoreTarget.value.slot]) return;
  const { slot: targetSlot, bundleId } = restoreTarget.value;

  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  removingBySlot.value = { ...removingBySlot.value, [targetSlot]: true };
  try {
    const res = await adminApi.deleteFont(targetSlot, bundleId);
    if (seq !== slotReqSeq[targetSlot]) return;
    setWeightConflict(targetSlot, false);
    emit("fontsUpdated", res.fonts);
    syncSlotInputs(res.fonts, [targetSlot]);
    uploadErrorBySlot.value = { ...uploadErrorBySlot.value, [targetSlot]: "" };
    manualErrorBySlot.value = { ...manualErrorBySlot.value, [targetSlot]: "" };
    restoreTarget.value = null;
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    restoreTarget.value = null;
    handleFontError(err, targetSlot);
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

        <template v-if="activeUploadedFont">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <strong>{{ activeUploadedFont.familyName || activeUploadedFont.originalName }}</strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
              {{ activeUploadedFont.originalName }} · {{ activeUploadedFont.format.toUpperCase() }}
            </span>
            <SemanticStamp
              v-if="activeUploadedFont.isVariable && activeUploadedFont.weightRange"
              tone="success"
            >
              {{
                tf(locale, "fontsVariableBadge", {
                  min: activeUploadedFont.weightRange[0],
                  max: activeUploadedFont.weightRange[1],
                })
              }}
            </SemanticStamp>
            <SemanticStamp v-else tone="info">
              {{ t(locale, "fontsStaticBadge") }}
            </SemanticStamp>
            <SemanticStamp
              v-if="
                activeUploadedFont.isVariable &&
                !isStandardFontWeightMap(activeUploadedFont.defaultWeights)
              "
              tone="info"
            >
              {{ t(locale, "fontsNonStandardBadge") }}
            </SemanticStamp>
            <SemanticStamp v-if="sharedAcrossSlots" tone="success">
              {{ t(locale, "fontsSharedAcrossSlots") }}
            </SemanticStamp>
          </div>

          <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{
              tf(locale, "fontsChunkSummary", {
                count: activeUploadedFont.chunkCount,
                avgKb: Math.max(1, Math.round(activeUploadedFont.avgChunkBytes / 1024)),
              })
            }}
            · {{ formatByteSize(activeUploadedFont.totalBytes) }}
          </p>

          <p
            v-if="activeUploadedFont.isVariable"
            class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
          >
            {{ t(locale, "fontsActiveWeights") }}{{
              FONT_WEIGHT_KEYS.map(
                (key) => `${t(locale, `fontWeight_${key}`)} ${draftWeights[key]}`,
              ).join(" · ")
            }}
          </p>
          <FeedbackNote v-else tone="info">{{ t(locale, "fontsStaticNote") }}</FeedbackNote>

          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              v-if="!sharedAcrossSlots"
              :disabled="anyBusy"
              @click="handleReuseFont(otherSlot, slot)"
            >
              <Icon :icon="Copy" :size="15" />
              <span>{{ tf(locale, "fontsApplyToOtherSlot", { slot: otherSlotLabel }) }}</span>
            </Button>
            <Button
              tone="error"
              :disabled="slotBusy"
              @click="
                restoreTarget = { slot, bundleId: activeUploadedFont.bundleId, isManual: false }
              "
            >
              {{ t(locale, "fontsRestoreDefault") }}
            </Button>
          </div>
        </template>

        <template v-else-if="activeManualFont">
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <strong class="wrap-anywhere">{{ activeManualFont.fontFamily }}</strong>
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
            <Button
              tone="error"
              :disabled="slotBusy"
              @click="restoreTarget = { slot, isManual: true }"
            >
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
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <SegmentedControl
            group-id="font-mode"
            :label="t(locale, 'fontsModeLabel')"
            :model-value="currentMode"
            :options="modeOptions"
            @update:model-value="setCurrentMode($event)"
          />
        </div>

        <template v-if="currentMode === 'upload'">
          <Field
            :label="`${activeUploadedFont ? t(locale, 'fontsReplaceLabel') : t(locale, 'fontsUploadLabel')} · ${t(locale, 'fontsApplyToSlot')}`"
            :hint="t(locale, 'fontsUploadHint')"
            :hint-id="`font-file-${slot}-hint`"
            :error="uploadError || undefined"
            :error-id="`font-file-${slot}-error`"
          >
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <input
                :id="`font-file-${slot}`"
                ref="fileInputRef"
                type="file"
                hidden
                accept=".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2"
                :disabled="slotBusy"
                @change="handleFileChange"
              >
              <Button
                :disabled="slotBusy || (applyToBoth && anyBusy)"
                :aria-describedby="
                  getFieldDescribedBy(`font-file-${slot}`, {
                    hint: true,
                    error: Boolean(uploadError),
                  })
                "
                @click="fileInputRef?.click()"
              >
                <Icon :icon="Upload" :size="15" />
                <span>
                  {{
                    uploading
                      ? t(locale, "fontsProcessing")
                      : activeUploadedFont
                        ? t(locale, "fontsReplaceLabel")
                        : t(locale, "fontsUploadLabel")
                  }}
                </span>
              </Button>
              <Button
                v-if="otherFont && !sharedAcrossSlots"
                :disabled="anyBusy"
                @click="handleReuseFont(slot, otherSlot)"
              >
                <Icon :icon="Copy" :size="15" />
                <span>
                  {{
                    tf(locale, "fontsReuseOtherSlot", {
                      slot: otherSlotLabel,
                      name: getFontDisplayName(otherFont),
                    })
                  }}
                </span>
              </Button>
            </div>
          </Field>
          <Checkline
            :id="`font-apply-both-${slot}`"
            v-model="applyToBoth"
            :disabled="anyBusy"
            :label="t(locale, 'fontsApplyToBoth')"
          />
          <FeedbackNote v-if="uploading" tone="info">{{
            t(locale, "fontsProcessing")
          }}</FeedbackNote>
          <p
            v-else-if="!activeFont"
            class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
          >
            {{ t(locale, "fontsUploadIntroNote") }}
          </p>
        </template>

        <template v-else>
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
              {{ savingManual ? t(locale, "saving") : t(locale, "fontsManualSave") }}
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
                    name: getFontDisplayName(otherFont),
                  })
                }}
              </span>
            </Button>
          </div>
        </template>
      </div>

      <FeedbackNote v-if="weightConflicts[slot]" tone="error">
        {{ t(locale, "fontsBundleConflict") }}
      </FeedbackNote>

      <details
        v-if="activeUploadedFont?.isVariable"
        class="group/weights border-t border-hairline pt-2.5"
      >
        <summary
          class="inline-flex items-center gap-1.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-secondary hover:text-ink font-sans font-ui-medium text-[14px]/[1.5] transition-colors duration-160 ease-ink"
        >
          <Icon
            :icon="ChevronRight"
            :size="14"
            class="transition-transform duration-160 ease-ink group-open/weights:rotate-90"
          />
          <span>{{ t(locale, "fontsFineTuneSummary") }}</span>
        </summary>
        <div
          class="grid grid-cols-2 md:grid-cols-5 gap-2.5 my-3 mb-2.5 items-start [&>*]:content-start"
        >
          <Field
            v-for="key in FONT_WEIGHT_KEYS"
            :key="key"
            :label="t(locale, `fontWeight_${key}`)"
            :html-for="`font-weight-${slot}-${key}`"
          >
            <input
              :id="`font-weight-${slot}-${key}`"
              class="tabular-nums px-2"
              type="number"
              :min="minWeight"
              :max="maxWeight"
              step="1"
              :disabled="slotBusy"
              :value="weightInputsBySlot[slot][key]"
              @input="handleWeightInput(key, ($event.target as HTMLInputElement).value)"
              @blur="handleWeightBlur(key)"
            >
          </Field>
        </div>
        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ t(locale, weightsDirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              type="button"
              :disabled="slotBusy || !weightsDirty"
              @click="handleDiscardWeights"
            >
              {{ t(locale, "discardChanges") }}
            </Button>
            <Button
              type="button"
              :disabled="slotBusy || weightsAtDefault"
              @click="handleUpdateWeights(true)"
            >
              {{ t(locale, "fontsResetWeights") }}
            </Button>
            <Button
              type="button"
              variant="primary"
              :disabled="slotBusy || !weightsDirty"
              @click="handleUpdateWeights(false)"
            >
              {{ savingWeights ? t(locale, "saving") : t(locale, "fontsSaveWeights") }}
            </Button>
          </div>
        </div>
      </details>

      <div class="border-t border-hairline pt-3 grid gap-4 content-start">
        <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
          {{
            showStaticSpecimen
              ? t(locale, "fontsSpecimenStaticTitle")
              : t(locale, "fontsSpecimenVariableTitle")
          }}
        </p>

        <div
          v-if="showStaticSpecimen"
          class="grid grid-cols-2 border-y border-hairline divide-x divide-hairline"
          :style="{ '--preview-font': previewFamily }"
        >
          <div class="min-w-0 grid content-start gap-2 p-2.5">
            <span
              class="font-sans font-ui-medium text-[13px]/[1.5] tabular-nums text-metadata [&>span]:block [&>span]:wrap-anywhere"
            >
              <span>{{ t(locale, "fontsSpecimenRegular") }}</span>
              <span>normal</span>
            </span>
            <p
              class="text-[15px] md:text-[17px] leading-[1.45] wrap-anywhere [font-family:var(--preview-font)] [font-weight:var(--sample-weight)] [font-synthesis:weight_style] [&>span]:block"
              style="--sample-weight: normal;"
            >
              <span>{{ t(locale, "fontsSpecimenZh") }}</span>
              <span>{{ t(locale, "fontsSpecimenEn") }}</span>
            </p>
          </div>
          <div class="min-w-0 grid content-start gap-2 p-2.5">
            <span
              class="font-sans font-ui-medium text-[13px]/[1.5] tabular-nums text-metadata [&>span]:block [&>span]:wrap-anywhere"
            >
              <span>{{ t(locale, "fontsSpecimenBold") }}</span>
              <span>bold</span>
            </span>
            <p
              class="text-[15px] md:text-[17px] leading-[1.45] wrap-anywhere [font-family:var(--preview-font)] [font-weight:var(--sample-weight)] [font-synthesis:weight_style] [&>span]:block"
              style="--sample-weight: bold;"
            >
              <span>{{ t(locale, "fontsSpecimenZh") }}</span>
              <span>{{ t(locale, "fontsSpecimenEn") }}</span>
            </p>
          </div>
        </div>

        <div
          v-else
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
              <span>
                {{
                  activeUploadedFont && !previewingManualDraft
                    ? draftWeights[key]
                    : DEFAULT_FONT_WEIGHTS[key]
                }}
              </span>
            </span>
            <p
              class="text-[15px] md:text-[17px] leading-[1.45] wrap-anywhere [font-family:var(--preview-font)] [font-weight:var(--sample-weight)] [font-synthesis:weight_style] [&>span]:block"
              :style="{
                '--sample-weight': String(
                  activeUploadedFont && !previewingManualDraft
                    ? draftWeights[key]
                    : DEFAULT_FONT_WEIGHTS[key],
                ),
              }"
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
      :message="
        restoreTarget?.isManual
          ? t(locale, 'fontsRestoreManualConfirm')
          : t(locale, 'fontsRestoreDefaultConfirm')
      "
      :confirm-label="t(locale, 'fontsRestoreDefault')"
      destructive
      :busy="restoreTarget !== null && removingBySlot[restoreTarget.slot]"
      @close="restoreTarget = null"
      @confirm="handleRestoreDefault"
    />
  </section>
</template>
