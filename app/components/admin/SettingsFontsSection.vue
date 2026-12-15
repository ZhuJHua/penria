<script setup lang="ts">
import { SlidersHorizontal } from "lucide-vue-next";
import { computed, ref, watch } from "vue";
import { t, tf } from "#shared/i18n";
import {
  DEFAULT_FONT_WEIGHTS,
  FONT_WEIGHT_KEYS,
  getActiveFontWeights,
  getSlotPreviewFontFamily,
  isStandardFontWeightMap,
} from "#shared/lib/fonts";
import type {
  CustomFontSlotConfig,
  CustomFontsSettings,
  FontSlot,
  FontWeightMap,
} from "#shared/schema";
import {
  Button,
  ConfirmDialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SegmentedControl,
  SemanticStamp,
} from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { formatByteSize } from "./format";

const MAX_FONT_BYTES = 32 * 1024 * 1024;
const ALLOWED_FONT_EXT = /\.(ttf|otf|woff2)$/i;

type WeightStrings = Record<keyof FontWeightMap, string>;

function resolveInitialWeights(font: CustomFontSlotConfig | null): FontWeightMap {
  return { ...(getActiveFontWeights(font) ?? DEFAULT_FONT_WEIGHTS) };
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
  slotUpdated: [slot: FontSlot, font: CustomFontSlotConfig | null];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale, toast } = useAdminLocale();
const slot = ref<FontSlot>("reading");

const weightInputsBySlot = ref<Record<FontSlot, WeightStrings>>({
  reading: weightsToStrings(resolveInitialWeights(props.fonts.reading)),
  ui: weightsToStrings(resolveInitialWeights(props.fonts.ui)),
});
const uploadingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const savingWeightsBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const removingBySlot = ref<Record<FontSlot, boolean>>({ reading: false, ui: false });
const weightConflicts = ref<Partial<Record<FontSlot, boolean>>>({});
const restoreTarget = ref<{ slot: FontSlot; bundleId: string } | null>(null);
const uploadErrorBySlot = ref<Record<FontSlot, string>>({ reading: "", ui: "" });

const busySlot: Record<FontSlot, boolean> = { reading: false, ui: false };
const slotReqSeq: Record<FontSlot, number> = { reading: 0, ui: 0 };

const activeFont = computed(() => props.fonts[slot.value]);
const uploading = computed(() => uploadingBySlot.value[slot.value]);
const savingWeights = computed(() => savingWeightsBySlot.value[slot.value]);
const removing = computed(() => removingBySlot.value[slot.value]);
const slotBusy = computed(() => uploading.value || savingWeights.value || removing.value);
const uploadError = computed(() => uploadErrorBySlot.value[slot.value]);

function getDraftWeightsFor(target: FontSlot) {
  const f = props.fonts[target];
  return parseWeightMap(
    weightInputsBySlot.value[target],
    resolveInitialWeights(f),
    f?.weightRange ?? null,
  );
}

function isSlotDirty(target: FontSlot) {
  const f = props.fonts[target];
  if (!f?.isVariable) return false;
  return !sameWeights(getDraftWeightsFor(target), getActiveFontWeights(f));
}

const readingDirty = computed(() => isSlotDirty("reading"));
const uiDirty = computed(() => isSlotDirty("ui"));
const weightsDirty = computed(() =>
  slot.value === "reading" ? readingDirty.value : uiDirty.value,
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
    activeFont.value?.isVariable &&
      sameWeights(draftWeights.value, activeFont.value.defaultWeights),
  ),
);
const minWeight = computed(() => activeFont.value?.weightRange?.[0] ?? 100);
const maxWeight = computed(() => activeFont.value?.weightRange?.[1] ?? 900);
const previewFamily = computed(() => getSlotPreviewFontFamily(slot.value, activeFont.value));
const activeSlotLabel = computed(() =>
  t(locale.value, slot.value === "reading" ? "fontsSlotReading" : "fontsSlotUi"),
);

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

function setWeightConflict(target: FontSlot, conflict: boolean) {
  weightConflicts.value = { ...weightConflicts.value, [target]: conflict };
}

async function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;

  const targetSlot = slot.value;
  if (busySlot[targetSlot]) return;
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

  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  uploadingBySlot.value = { ...uploadingBySlot.value, [targetSlot]: true };
  try {
    const res = await adminApi.uploadFont(targetSlot, file);
    if (seq !== slotReqSeq[targetSlot]) return;
    setWeightConflict(targetSlot, false);
    emit("slotUpdated", targetSlot, res.font);
    weightInputsBySlot.value = {
      ...weightInputsBySlot.value,
      [targetSlot]: weightsToStrings(resolveInitialWeights(res.font)),
    };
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
    busySlot[targetSlot] = false;
    if (seq === slotReqSeq[targetSlot]) {
      uploadingBySlot.value = { ...uploadingBySlot.value, [targetSlot]: false };
    }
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
    emit("slotUpdated", targetSlot, err.details!.currentFont as CustomFontSlotConfig | null);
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
  if (!targetFont?.isVariable || busySlot[targetSlot]) return;
  const targetBundleId = targetFont.bundleId;

  busySlot[targetSlot] = true;
  const seq = ++slotReqSeq[targetSlot];
  savingWeightsBySlot.value = { ...savingWeightsBySlot.value, [targetSlot]: true };
  try {
    const res = await adminApi.updateFontWeights(targetSlot, {
      expectedBundleId: targetBundleId,
      ...(reset ? { resetToDefaults: true } : { weights: getDraftWeightsFor(targetSlot) }),
    });
    if (
      seq !== slotReqSeq[targetSlot] ||
      props.fonts[targetSlot]?.bundleId !== targetBundleId ||
      res.font.bundleId !== targetBundleId
    ) {
      return;
    }
    setWeightConflict(targetSlot, false);
    emit("slotUpdated", targetSlot, res.font);
    weightInputsBySlot.value = {
      ...weightInputsBySlot.value,
      [targetSlot]: weightsToStrings(resolveInitialWeights(res.font)),
    };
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
    await adminApi.deleteFont(targetSlot, bundleId);
    if (seq !== slotReqSeq[targetSlot]) return;
    setWeightConflict(targetSlot, false);
    emit("slotUpdated", targetSlot, null);
    weightInputsBySlot.value = {
      ...weightInputsBySlot.value,
      [targetSlot]: weightsToStrings({ ...DEFAULT_FONT_WEIGHTS }),
    };
    uploadErrorBySlot.value = { ...uploadErrorBySlot.value, [targetSlot]: "" };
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
    class="settings-section"
    tabindex="-1"
    aria-labelledby="settings-fonts-heading"
  >
    <h2 id="settings-fonts-heading" class="section-title">
      {{ t(locale, "settingsGroupFonts") }}
    </h2>

    <div class="form-stack">
      <p class="meta">{{ t(locale, "fontsIntro") }}</p>

      <div class="od-cluster">
        <SegmentedControl
          group-id="font-slot"
          :label="t(locale, 'fontsRoleLabel')"
          v-model="slot"
          :options="slotOptions"
        />
      </div>

      <div class="surface-inset form-stack">
        <span class="meta"> {{ t(locale, "fontsCurrentActive") }} · {{ activeSlotLabel }} </span>

        <template v-if="activeFont">
          <div class="od-cluster">
            <strong>{{ activeFont.familyName || activeFont.originalName }}</strong>
            <span class="meta">
              {{ activeFont.originalName }} · {{ activeFont.format.toUpperCase() }}
            </span>
            <SemanticStamp v-if="activeFont.isVariable && activeFont.weightRange" tone="success">
              {{
                tf(locale, "fontsVariableBadge", {
                  min: activeFont.weightRange[0],
                  max: activeFont.weightRange[1],
                })
              }}
            </SemanticStamp>
            <SemanticStamp v-else tone="info">
              {{ t(locale, "fontsStaticBadge") }}
            </SemanticStamp>
            <SemanticStamp
              v-if="activeFont.isVariable && !isStandardFontWeightMap(activeFont.defaultWeights)"
              tone="info"
            >
              {{ t(locale, "fontsNonStandardBadge") }}
            </SemanticStamp>
          </div>

          <p class="meta">
            {{
              tf(locale, "fontsChunkSummary", {
                count: activeFont.chunkCount,
                avgKb: Math.max(1, Math.round(activeFont.avgChunkBytes / 1024)),
              })
            }}
            · {{ formatByteSize(activeFont.totalBytes) }}
          </p>

          <p v-if="activeFont.isVariable" class="meta">
            {{ t(locale, "fontsActiveWeights") }}{{
              FONT_WEIGHT_KEYS.map(
                (key) => `${t(locale, `fontWeight_${key}`)} ${draftWeights[key]}`,
              ).join(" · ")
            }}
          </p>
          <FeedbackNote v-else tone="info">{{ t(locale, "fontsStaticNote") }}</FeedbackNote>

          <div class="od-cluster">
            <Button
              tone="error"
              :disabled="slotBusy"
              @click="restoreTarget = { slot, bundleId: activeFont.bundleId }"
            >
              {{ t(locale, "fontsRestoreDefault") }}
            </Button>
          </div>
        </template>

        <div v-else class="od-cluster">
          <strong>{{ t(locale, "fontsSourceDefault") }}</strong>
          <span class="meta">
            {{
              slot === "reading"
                ? t(locale, "fontsDefaultReadingStack")
                : t(locale, "fontsDefaultUiStack")
            }}
          </span>
        </div>
      </div>

      <div class="font-upload form-stack">
        <Field
          :label="`${activeFont ? t(locale, 'fontsReplaceLabel') : t(locale, 'fontsUploadLabel')} · ${t(locale, 'fontsApplyToSlot')}`"
          :html-for="`font-file-${slot}`"
          :hint="t(locale, 'fontsUploadHint')"
          :error="uploadError || undefined"
        >
          <input
            :id="`font-file-${slot}`"
            type="file"
            accept=".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2"
            :disabled="slotBusy"
            :aria-invalid="uploadError ? 'true' : undefined"
            :aria-describedby="
              getFieldDescribedBy(`font-file-${slot}`, {
                hint: true,
                error: Boolean(uploadError),
              })
            "
            @change="handleFileChange"
          >
        </Field>
        <FeedbackNote v-if="uploading" tone="info">{{ t(locale, "fontsProcessing") }}</FeedbackNote>
        <p v-else-if="!activeFont" class="meta">{{ t(locale, "fontsUploadIntroNote") }}</p>
      </div>

      <FeedbackNote v-if="weightConflicts[slot]" tone="error">
        {{ t(locale, "fontsBundleConflict") }}
      </FeedbackNote>

      <details v-if="activeFont?.isVariable" class="font-tune">
        <summary>
          <Icon :icon="SlidersHorizontal" :size="14" />
          <span>{{ t(locale, "fontsFineTuneSummary") }}</span>
        </summary>
        <div class="font-tune-grid">
          <Field
            v-for="key in FONT_WEIGHT_KEYS"
            :key="key"
            :label="t(locale, `fontWeight_${key}`)"
            :html-for="`font-weight-${slot}-${key}`"
          >
            <input
              :id="`font-weight-${slot}-${key}`"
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
        <div class="settings-section-footer">
          <span class="meta">
            {{ t(locale, weightsDirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="od-cluster">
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

      <div class="font-specimen form-stack">
        <p class="meta">
          {{
            activeFont && !activeFont.isVariable
              ? t(locale, "fontsSpecimenStaticTitle")
              : t(locale, "fontsSpecimenVariableTitle")
          }}
        </p>

        <div
          v-if="activeFont && !activeFont.isVariable"
          class="font-preview font-preview-static"
          :style="{ '--preview-font': previewFamily }"
        >
          <div class="font-sample">
            <span class="font-weight-number">
              <span>{{ t(locale, "fontsSpecimenRegular") }}</span>
              <span>normal</span>
            </span>
            <p style="--sample-weight: normal;">
              <span>{{ t(locale, "fontsSpecimenZh") }}</span>
              <span>{{ t(locale, "fontsSpecimenEn") }}</span>
            </p>
          </div>
          <div class="font-sample">
            <span class="font-weight-number">
              <span>{{ t(locale, "fontsSpecimenBold") }}</span>
              <span>bold</span>
            </span>
            <p style="--sample-weight: bold;">
              <span>{{ t(locale, "fontsSpecimenZh") }}</span>
              <span>{{ t(locale, "fontsSpecimenEn") }}</span>
            </p>
          </div>
        </div>

        <div v-else class="font-preview" :style="{ '--preview-font': previewFamily }">
          <div v-for="key in FONT_WEIGHT_KEYS" :key="key" class="font-sample">
            <span class="font-weight-number">
              <span>{{ t(locale, `fontWeight_${key}`) }}</span>
              <span>{{ activeFont ? draftWeights[key] : DEFAULT_FONT_WEIGHTS[key] }}</span>
            </span>
            <p
              :style="{
                '--sample-weight': String(
                  activeFont ? draftWeights[key] : DEFAULT_FONT_WEIGHTS[key],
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
      :message="t(locale, 'fontsRestoreDefaultConfirm')"
      :confirm-label="t(locale, 'fontsRestoreDefault')"
      destructive
      :busy="restoreTarget !== null && removingBySlot[restoreTarget.slot]"
      @close="restoreTarget = null"
      @confirm="handleRestoreDefault"
    />
  </section>
</template>
