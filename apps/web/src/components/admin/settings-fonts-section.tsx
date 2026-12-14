import type {
  CustomFontSlotConfig,
  CustomFontsSettings,
  FontSlot,
  FontWeightMap,
} from "@penria/schema";
import { SlidersHorizontal } from "lucide-react";
import { type ChangeEvent, type CSSProperties, useEffect, useRef, useState } from "react";
import {
  Button,
  ConfirmDialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SegmentedControl,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { t, tf } from "@/i18n";
import {
  DEFAULT_FONT_WEIGHTS,
  FONT_WEIGHT_KEYS,
  getActiveFontWeights,
  getSlotPreviewFontFamily,
  isStandardFontWeightMap,
} from "@/lib/fonts";
import { AdminApiError, adminApi } from "./api";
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

interface SettingsFontsSectionProps {
  fonts: CustomFontsSettings;
  onSlotUpdated: (slot: FontSlot, font: CustomFontSlotConfig | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  onUnauthorized?: () => void;
}

export function SettingsFontsSection({
  fonts,
  onSlotUpdated,
  onDirtyChange,
  onUnauthorized,
}: SettingsFontsSectionProps) {
  const { locale, toast } = useSite();
  const [slot, setSlot] = useState<FontSlot>("reading");

  // Keep unsaved weight drafts, per-slot mutation lock, errors, and request tokens isolated per slot.
  const [weightInputsBySlot, setWeightInputsBySlot] = useState<Record<FontSlot, WeightStrings>>(
    () => ({
      reading: weightsToStrings(resolveInitialWeights(fonts.reading)),
      ui: weightsToStrings(resolveInitialWeights(fonts.ui)),
    }),
  );
  const [uploadingBySlot, setUploadingBySlot] = useState<Record<FontSlot, boolean>>({
    reading: false,
    ui: false,
  });
  const [savingWeightsBySlot, setSavingWeightsBySlot] = useState<Record<FontSlot, boolean>>({
    reading: false,
    ui: false,
  });
  const [removingBySlot, setRemovingBySlot] = useState<Record<FontSlot, boolean>>({
    reading: false,
    ui: false,
  });
  const [weightConflicts, setWeightConflicts] = useState<Partial<Record<FontSlot, boolean>>>({});
  const [restoreTarget, setRestoreTarget] = useState<{ slot: FontSlot; bundleId: string } | null>(
    null,
  );
  const [uploadErrorBySlot, setUploadErrorBySlot] = useState<Record<FontSlot, string>>({
    reading: "",
    ui: "",
  });

  const fontsRef = useRef(fonts);
  fontsRef.current = fonts;
  const busySlotRef = useRef<Record<FontSlot, boolean>>({ reading: false, ui: false });
  const slotReqSeqRef = useRef<Record<FontSlot, number>>({ reading: 0, ui: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeFont = fonts[slot];
  const uploading = uploadingBySlot[slot];
  const savingWeights = savingWeightsBySlot[slot];
  const removing = removingBySlot[slot];
  const slotBusy = uploading || savingWeights || removing;
  const uploadError = uploadErrorBySlot[slot];

  const getDraftWeightsFor = (target: FontSlot) => {
    const f = fonts[target];
    return parseWeightMap(
      weightInputsBySlot[target],
      resolveInitialWeights(f),
      f?.weightRange ?? null,
    );
  };

  const isSlotDirty = (target: FontSlot) => {
    const f = fonts[target];
    if (!f?.isVariable) return false;
    return !sameWeights(getDraftWeightsFor(target), getActiveFontWeights(f));
  };

  const readingDirty = isSlotDirty("reading");
  const uiDirty = isSlotDirty("ui");
  const weightsDirty = slot === "reading" ? readingDirty : uiDirty;

  useEffect(() => {
    onDirtyChange(readingDirty || uiDirty);
  }, [onDirtyChange, readingDirty, uiDirty]);

  const draftWeights = getDraftWeightsFor(slot);
  const weightsAtDefault = Boolean(
    activeFont?.isVariable && sameWeights(draftWeights, activeFont.defaultWeights),
  );
  const minWeight = activeFont?.weightRange?.[0] ?? 100;
  const maxWeight = activeFont?.weightRange?.[1] ?? 900;
  const previewFamily = getSlotPreviewFontFamily(slot, activeFont);

  function setWeightConflict(target: FontSlot, conflict: boolean) {
    setWeightConflicts((prev) => ({ ...prev, [target]: conflict }));
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const targetSlot = slot;
    if (busySlotRef.current[targetSlot]) return;
    setUploadErrorBySlot((prev) => ({ ...prev, [targetSlot]: "" }));

    if (!ALLOWED_FONT_EXT.test(file.name)) {
      setUploadErrorBySlot((prev) => ({ ...prev, [targetSlot]: t(locale, "fontsUploadError") }));
      return;
    }
    if (file.size > MAX_FONT_BYTES) {
      setUploadErrorBySlot((prev) => ({ ...prev, [targetSlot]: t(locale, "fontsFileTooLarge") }));
      return;
    }

    busySlotRef.current[targetSlot] = true;
    const seq = ++slotReqSeqRef.current[targetSlot];
    setUploadingBySlot((prev) => ({ ...prev, [targetSlot]: true }));
    try {
      const res = await adminApi.uploadFont(targetSlot, file);
      if (seq !== slotReqSeqRef.current[targetSlot]) return;
      setWeightConflict(targetSlot, false);
      onSlotUpdated(targetSlot, res.font);
      setWeightInputsBySlot((prev) => ({
        ...prev,
        [targetSlot]: weightsToStrings(resolveInitialWeights(res.font)),
      }));
      if (res.font.isVariable && res.font.weightRange) {
        toast(
          tf(locale, "fontsUploadVariableSuccess", {
            min: res.font.weightRange[0],
            max: res.font.weightRange[1],
          }),
          "success",
        );
      } else {
        toast(t(locale, "fontsUploadStaticSuccess"), "success");
      }
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (seq === slotReqSeqRef.current[targetSlot]) {
        setUploadErrorBySlot((prev) => ({
          ...prev,
          [targetSlot]: err instanceof AdminApiError ? err.message : t(locale, "fontsUploadError"),
        }));
      }
    } finally {
      busySlotRef.current[targetSlot] = false;
      if (seq === slotReqSeqRef.current[targetSlot]) {
        setUploadingBySlot((prev) => ({ ...prev, [targetSlot]: false }));
      }
    }
  };

  const handleWeightInput = (key: keyof FontWeightMap, raw: string) => {
    const targetSlot = slot;
    setWeightInputsBySlot((prev) => ({
      ...prev,
      [targetSlot]: { ...prev[targetSlot], [key]: raw },
    }));
  };

  const handleWeightBlur = (key: keyof FontWeightMap) => {
    const targetSlot = slot;
    const clamped = getDraftWeightsFor(targetSlot)[key];
    setWeightInputsBySlot((prev) => ({
      ...prev,
      [targetSlot]: { ...prev[targetSlot], [key]: String(clamped) },
    }));
  };

  const handleDiscardWeights = () => {
    setWeightConflict(slot, false);
    const targetSlot = slot;
    setWeightInputsBySlot((prev) => ({
      ...prev,
      [targetSlot]: weightsToStrings(resolveInitialWeights(fonts[targetSlot])),
    }));
  };

  function handleFontError(err: unknown, targetSlot: FontSlot) {
    if (err instanceof AdminApiError && err.code === "font_bundle_conflict") {
      setWeightConflict(targetSlot, true);
      onSlotUpdated(targetSlot, err.details!.currentFont as CustomFontSlotConfig | null);
      return;
    }
    if (err instanceof AdminApiError && err.status === 401) {
      onUnauthorized?.();
      return;
    }
    toast(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"), "error");
  }

  const handleUpdateWeights = async (reset: boolean) => {
    const targetSlot = slot;
    const targetFont = fontsRef.current[targetSlot];
    if (!targetFont?.isVariable || busySlotRef.current[targetSlot]) return;
    const targetBundleId = targetFont.bundleId;

    busySlotRef.current[targetSlot] = true;
    const seq = ++slotReqSeqRef.current[targetSlot];
    setSavingWeightsBySlot((prev) => ({ ...prev, [targetSlot]: true }));
    try {
      const res = await adminApi.updateFontWeights(targetSlot, {
        expectedBundleId: targetBundleId,
        ...(reset ? { resetToDefaults: true } : { weights: getDraftWeightsFor(targetSlot) }),
      });
      if (
        seq !== slotReqSeqRef.current[targetSlot] ||
        fontsRef.current[targetSlot]?.bundleId !== targetBundleId ||
        res.font.bundleId !== targetBundleId
      ) {
        return;
      }
      setWeightConflict(targetSlot, false);
      onSlotUpdated(targetSlot, res.font);
      setWeightInputsBySlot((prev) => ({
        ...prev,
        [targetSlot]: weightsToStrings(resolveInitialWeights(res.font)),
      }));
      toast(t(locale, "saved"), "success");
    } catch (err) {
      handleFontError(err, targetSlot);
    } finally {
      busySlotRef.current[targetSlot] = false;
      if (seq === slotReqSeqRef.current[targetSlot]) {
        setSavingWeightsBySlot((prev) => ({ ...prev, [targetSlot]: false }));
      }
    }
  };

  const handleRestoreDefault = async () => {
    if (!restoreTarget || busySlotRef.current[restoreTarget.slot]) return;
    const { slot: targetSlot, bundleId } = restoreTarget;

    busySlotRef.current[targetSlot] = true;
    const seq = ++slotReqSeqRef.current[targetSlot];
    setRemovingBySlot((prev) => ({ ...prev, [targetSlot]: true }));
    try {
      await adminApi.deleteFont(targetSlot, bundleId);
      if (seq !== slotReqSeqRef.current[targetSlot]) return;
      setWeightConflict(targetSlot, false);
      onSlotUpdated(targetSlot, null);
      setWeightInputsBySlot((prev) => ({
        ...prev,
        [targetSlot]: weightsToStrings({ ...DEFAULT_FONT_WEIGHTS }),
      }));
      setUploadErrorBySlot((prev) => ({ ...prev, [targetSlot]: "" }));
      setRestoreTarget(null);
      toast(t(locale, "saved"), "success");
    } catch (err) {
      setRestoreTarget(null);
      handleFontError(err, targetSlot);
    } finally {
      busySlotRef.current[targetSlot] = false;
      setRemovingBySlot((prev) => ({ ...prev, [targetSlot]: false }));
    }
  };

  const activeSlotLabel = t(locale, slot === "reading" ? "fontsSlotReading" : "fontsSlotUi");

  return (
    <section
      className="settings-section"
      id="typography-fonts"
      tabIndex={-1}
      aria-labelledby="settings-fonts-heading"
    >
      <h2 className="section-title" id="settings-fonts-heading">
        {t(locale, "settingsGroupFonts")}
      </h2>

      <div className="form-stack">
        <p className="meta">{t(locale, "fontsIntro")}</p>

        <div className="od-cluster">
          <SegmentedControl
            groupId="font-slot"
            ariaLabel={t(locale, "fontsRoleLabel")}
            value={slot}
            onChange={setSlot}
            options={[
              {
                value: "reading",
                label: readingDirty
                  ? `${t(locale, "fontsSlotReading")} *`
                  : t(locale, "fontsSlotReading"),
              },
              {
                value: "ui",
                label: uiDirty ? `${t(locale, "fontsSlotUi")} *` : t(locale, "fontsSlotUi"),
              },
            ]}
          />
        </div>

        <div className="surface-inset form-stack">
          <span className="meta">
            {t(locale, "fontsCurrentActive")} · {activeSlotLabel}
          </span>

          {activeFont ? (
            <>
              <div className="od-cluster">
                <strong>{activeFont.familyName || activeFont.originalName}</strong>
                <span className="meta">
                  {activeFont.originalName} · {activeFont.format.toUpperCase()}
                </span>
                {activeFont.isVariable && activeFont.weightRange ? (
                  <SemanticStamp tone="success">
                    {tf(locale, "fontsVariableBadge", {
                      min: activeFont.weightRange[0],
                      max: activeFont.weightRange[1],
                    })}
                  </SemanticStamp>
                ) : (
                  <SemanticStamp tone="info">{t(locale, "fontsStaticBadge")}</SemanticStamp>
                )}
                {activeFont.isVariable && !isStandardFontWeightMap(activeFont.defaultWeights) ? (
                  <SemanticStamp tone="info">{t(locale, "fontsNonStandardBadge")}</SemanticStamp>
                ) : null}
              </div>

              <p className="meta">
                {tf(locale, "fontsChunkSummary", {
                  count: activeFont.chunkCount,
                  avgKb: Math.max(1, Math.round(activeFont.avgChunkBytes / 1024)),
                })}{" "}
                · {formatByteSize(activeFont.totalBytes)}
              </p>

              {activeFont.isVariable ? (
                <p className="meta">
                  {t(locale, "fontsActiveWeights")}
                  {FONT_WEIGHT_KEYS.map(
                    (key) => `${t(locale, `fontWeight_${key}`)} ${draftWeights[key]}`,
                  ).join(" · ")}
                </p>
              ) : (
                <FeedbackNote tone="info">{t(locale, "fontsStaticNote")}</FeedbackNote>
              )}

              <div className="od-cluster">
                <Button
                  tone="error"
                  disabled={slotBusy}
                  onClick={() => setRestoreTarget({ slot, bundleId: activeFont.bundleId })}
                >
                  {t(locale, "fontsRestoreDefault")}
                </Button>
              </div>
            </>
          ) : (
            <div className="od-cluster">
              <strong>{t(locale, "fontsSourceDefault")}</strong>
              <span className="meta">
                {slot === "reading"
                  ? t(locale, "fontsDefaultReadingStack")
                  : t(locale, "fontsDefaultUiStack")}
              </span>
            </div>
          )}
        </div>

        <div className="font-upload form-stack">
          <Field
            label={`${activeFont ? t(locale, "fontsReplaceLabel") : t(locale, "fontsUploadLabel")} · ${t(locale, "fontsApplyToSlot")}`}
            htmlFor={`font-file-${slot}`}
            hint={t(locale, "fontsUploadHint")}
            error={uploadError || undefined}
          >
            <input
              ref={fileInputRef}
              id={`font-file-${slot}`}
              type="file"
              accept=".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2"
              disabled={slotBusy}
              aria-invalid={uploadError ? "true" : undefined}
              aria-describedby={getFieldDescribedBy(`font-file-${slot}`, {
                hint: true,
                error: Boolean(uploadError),
              })}
              onChange={handleFileChange}
            />
          </Field>
          {uploading ? (
            <FeedbackNote tone="info">{t(locale, "fontsProcessing")}</FeedbackNote>
          ) : !activeFont ? (
            <p className="meta">{t(locale, "fontsUploadIntroNote")}</p>
          ) : null}
        </div>

        {weightConflicts[slot] ? (
          <FeedbackNote tone="error">{t(locale, "fontsBundleConflict")}</FeedbackNote>
        ) : null}
        {activeFont?.isVariable ? (
          <details className="font-tune">
            <summary>
              <Icon icon={SlidersHorizontal} size={14} />
              <span>{t(locale, "fontsFineTuneSummary")}</span>
            </summary>
            <div className="font-tune-grid">
              {FONT_WEIGHT_KEYS.map((key) => (
                <Field
                  key={key}
                  label={t(locale, `fontWeight_${key}`)}
                  htmlFor={`font-weight-${slot}-${key}`}
                >
                  <input
                    id={`font-weight-${slot}-${key}`}
                    type="number"
                    min={minWeight}
                    max={maxWeight}
                    step={1}
                    disabled={slotBusy}
                    value={weightInputsBySlot[slot][key]}
                    onChange={(e) => handleWeightInput(key, e.target.value)}
                    onBlur={() => handleWeightBlur(key)}
                  />
                </Field>
              ))}
            </div>
            <div className="settings-section-footer">
              <span className="meta">
                {t(locale, weightsDirty ? "settingsSectionDirty" : "settingsSectionSaved")}
              </span>
              <div className="od-cluster">
                <Button
                  type="button"
                  disabled={slotBusy || !weightsDirty}
                  onClick={handleDiscardWeights}
                >
                  {t(locale, "discardChanges")}
                </Button>
                <Button
                  type="button"
                  disabled={slotBusy || weightsAtDefault}
                  onClick={() => void handleUpdateWeights(true)}
                >
                  {t(locale, "fontsResetWeights")}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={slotBusy || !weightsDirty}
                  onClick={() => void handleUpdateWeights(false)}
                >
                  {savingWeights ? t(locale, "saving") : t(locale, "fontsSaveWeights")}
                </Button>
              </div>
            </div>
          </details>
        ) : null}

        <div className="font-specimen form-stack">
          <p className="meta">
            {activeFont && !activeFont.isVariable
              ? t(locale, "fontsSpecimenStaticTitle")
              : t(locale, "fontsSpecimenVariableTitle")}
          </p>

          {activeFont && !activeFont.isVariable ? (
            <div
              className="font-preview font-preview-static"
              style={{ "--preview-font": previewFamily } as CSSProperties}
            >
              <div className="font-sample">
                <span className="font-weight-number">
                  <span>{t(locale, "fontsSpecimenRegular")}</span>
                  <span>normal</span>
                </span>
                <p style={{ "--sample-weight": "normal" } as CSSProperties}>
                  <span>{t(locale, "fontsSpecimenZh")}</span>
                  <span>{t(locale, "fontsSpecimenEn")}</span>
                </p>
              </div>
              <div className="font-sample">
                <span className="font-weight-number">
                  <span>{t(locale, "fontsSpecimenBold")}</span>
                  <span>bold</span>
                </span>
                <p style={{ "--sample-weight": "bold" } as CSSProperties}>
                  <span>{t(locale, "fontsSpecimenZh")}</span>
                  <span>{t(locale, "fontsSpecimenEn")}</span>
                </p>
              </div>
            </div>
          ) : (
            <div
              className="font-preview"
              style={{ "--preview-font": previewFamily } as CSSProperties}
            >
              {FONT_WEIGHT_KEYS.map((key) => {
                const weight = activeFont ? draftWeights[key] : DEFAULT_FONT_WEIGHTS[key];
                return (
                  <div className="font-sample" key={key}>
                    <span className="font-weight-number">
                      <span>{t(locale, `fontWeight_${key}`)}</span>
                      <span>{weight}</span>
                    </span>
                    <p style={{ "--sample-weight": String(weight) } as CSSProperties}>
                      <span>{t(locale, "fontsSpecimenZh")}</span>
                      <span>{t(locale, "fontsSpecimenEn")}</span>
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={restoreTarget !== null}
        onClose={() => setRestoreTarget(null)}
        onConfirm={() => void handleRestoreDefault()}
        title={t(locale, "fontsRestoreDefault")}
        message={t(locale, "fontsRestoreDefaultConfirm")}
        confirmLabel={t(locale, "fontsRestoreDefault")}
        destructive
        busy={restoreTarget !== null && removingBySlot[restoreTarget.slot]}
      />
    </section>
  );
}
