import {
  type CustomFontsSettings,
  type FontSlot,
  fontSlotSchema,
  type ManualFontSlotConfig,
  type SetManualFontInput,
  setManualFontSchema,
} from "../../../shared/schema";
import { FontError } from "../errors";
import { parseSchemaOnce } from "../validation";
import type { SettingsService } from "./settings";

function parseFontSlot(rawSlot: string): FontSlot {
  const parsed = fontSlotSchema.safeParse(rawSlot);
  if (!parsed.success) {
    throw new FontError("invalid_slot", 400, "Font slot must be 'reading' or 'ui'");
  }
  return parsed.data;
}

export class FontService {
  private settingsQueue: Promise<void> = Promise.resolve();

  constructor(private readonly settings: SettingsService) {}

  private runSettingsMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.settingsQueue.then(fn, fn);
    this.settingsQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async setManual(
    rawSlot: string,
    rawInput: SetManualFontInput,
  ): Promise<{ font: ManualFontSlotConfig; fonts: CustomFontsSettings }> {
    const slot = parseFontSlot(rawSlot);
    const input = parseSchemaOnce(setManualFontSchema, rawInput);
    const applyToBoth = Boolean(input.applyToBoth);

    const config: ManualFontSlotConfig = {
      source: "manual",
      fontFamily: input.fontFamily,
      updatedAt: new Date().toISOString(),
    };

    const fonts = await this.runSettingsMutation(async () => {
      const current = await this.settings.getFresh();
      return this.settings.updateFonts(
        applyToBoth
          ? { reading: { ...config }, ui: { ...config } }
          : { ...current.fonts, [slot]: config },
      );
    });

    return { font: config, fonts };
  }

  async reuse(
    rawTargetSlot: string,
    rawSourceSlot: string,
  ): Promise<{ font: ManualFontSlotConfig; fonts: CustomFontsSettings }> {
    const targetSlot = parseFontSlot(rawTargetSlot);
    const sourceSlot = parseFontSlot(rawSourceSlot);
    if (targetSlot === sourceSlot) {
      throw new FontError("invalid_slot", 400, "Target and source font slots must differ");
    }

    return this.runSettingsMutation(async () => {
      const currentSettings = await this.settings.getFresh();
      const source = currentSettings.fonts[sourceSlot];
      if (!source) {
        throw new FontError(
          "font_not_configured",
          404,
          "No custom font is configured in source slot",
        );
      }
      const cloned: ManualFontSlotConfig = { ...source };
      const fonts = await this.settings.updateFonts({
        ...currentSettings.fonts,
        [targetSlot]: cloned,
      });
      return { font: cloned, fonts };
    });
  }

  async remove(rawSlot: string): Promise<{ deleted: true; fonts: CustomFontsSettings }> {
    const slot = parseFontSlot(rawSlot);

    const fonts = await this.runSettingsMutation(async () => {
      const currentSettings = await this.settings.getFresh();
      return this.settings.updateFonts({
        ...currentSettings.fonts,
        [slot]: null,
      });
    });

    return { deleted: true, fonts };
  }
}
