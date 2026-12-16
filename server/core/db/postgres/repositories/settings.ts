import { eq, sql } from "drizzle-orm";
import type { SettingsRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { siteSettings } from "../schema";
import { getAllSettingsTx, writeSettingsTx } from "./shared";

export function createPostgresSettingsRepository(db: PenriaPostgresDatabase): SettingsRepository {
  return {
    getAll: () => getAllSettingsTx(db),
    get: async (key) => {
      const [row] = await db
        .select({ valueJson: siteSettings.valueJson })
        .from(siteSettings)
        .where(eq(siteSettings.key, key))
        .limit(1);
      return row?.valueJson;
    },
    setMany: async (values) => {
      await db.transaction((tx) => writeSettingsTx(tx, values));
    },
    seedIfEmpty: async (values) => {
      await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ key: siteSettings.key })
          .from(siteSettings)
          .where(sql`left(${siteSettings.key}, 2) <> '__'`)
          .limit(1);
        if (!existing) {
          await writeSettingsTx(tx, values);
        }
      });
    },
  };
}
