import { eq, sql } from "drizzle-orm";
import type { SettingsRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { siteSettings } from "../schema";
import { getAllSettingsTx, LOCK_SETTINGS, writeSettingsTx } from "./shared";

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
    update: (compute) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_SETTINGS})`);
        const current = await getAllSettingsTx(tx);
        const patch = compute(current);
        if (Object.keys(patch).length > 0) {
          await writeSettingsTx(tx, patch);
          return { ...current, ...patch };
        }
        return current;
      }),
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
