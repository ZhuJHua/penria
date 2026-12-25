import { eq, sql } from "drizzle-orm";
import type { SettingsRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { siteSettings } from "../schema";
import { getAllSettingsTx, type RunSqliteTx, writeSettingsTx } from "./shared";

export function createSqliteSettingsRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): SettingsRepository {
  return {
    getAll: async () => getAllSettingsTx(db),
    get: async (key) =>
      db.select().from(siteSettings).where(eq(siteSettings.key, key)).get()?.valueJson,
    setMany: async (values) => {
      runTx((tx) => writeSettingsTx(tx, values), "immediate");
    },
    update: async (compute) =>
      runTx((tx) => {
        const current = getAllSettingsTx(tx);
        const patch = compute(current);
        if (Object.keys(patch).length > 0) {
          writeSettingsTx(tx, patch);
          return { ...current, ...patch };
        }
        return current;
      }, "immediate"),
    seedIfEmpty: async (values) => {
      runTx((tx) => {
        if (
          !tx
            .select({ key: siteSettings.key })
            .from(siteSettings)
            .where(sql`substr(${siteSettings.key}, 1, 2) != '__'`)
            .limit(1)
            .get()
        ) {
          writeSettingsTx(tx, values);
        }
      }, "immediate");
    },
  };
}
