import { eq, like, or } from "drizzle-orm";
import type { AdminRepository } from "../../repositories/types";
import type { PenriaDatabase } from "../client";
import { accounts, sessions, twoFactors, users, verifications } from "../schema";
import { type RunSqliteTx, writeSettingsTx } from "./shared";

export function createSqliteAdminRepository(
  db: PenriaDatabase,
  runTx: RunSqliteTx,
): AdminRepository {
  const setupRequiredSync = () => !db.select({ id: users.id }).from(users).limit(1).get();

  return {
    setupRequired: async () => setupRequiredSync(),
    findById: async (id) => db.select().from(users).where(eq(users.id, id)).get(),
    findPrimaryAdmin: async () => db.select().from(users).where(eq(users.role, "admin")).get(),
    claim: async (user, passwordHash, initialSettings) =>
      runTx((tx) => {
        if (tx.select({ id: users.id }).from(users).limit(1).get()) {
          throw new Error("Setup is closed");
        }
        if (initialSettings && Object.keys(initialSettings).length > 0) {
          writeSettingsTx(tx, initialSettings);
        }
        const created = tx
          .insert(users)
          .values({ ...user, emailVerified: true, role: "admin" })
          .returning()
          .get();
        tx.insert(accounts)
          .values({
            accountId: created.id,
            providerId: "credential",
            userId: created.id,
            password: passwordHash,
          })
          .run();
        return created.id;
      }, "immediate"),
    resetAllTwoFactor: async () =>
      runTx((tx) => {
        const deleted = Number(tx.delete(twoFactors).run().changes);
        const updated = Number(
          tx
            .update(users)
            .set({ twoFactorEnabled: false, updatedAt: new Date() })
            .where(eq(users.twoFactorEnabled, true))
            .run().changes,
        );
        tx.delete(sessions).run();
        tx.delete(verifications)
          .where(
            or(
              like(verifications.identifier, "2fa-%"),
              like(verifications.identifier, "trust-device-%"),
            ),
          )
          .run();
        return Math.max(deleted, updated);
      }, "immediate"),
  };
}
