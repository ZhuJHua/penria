import { eq, like, or, sql } from "drizzle-orm";
import type { AdminRepository } from "../../repositories/types";
import type { PenriaPostgresDatabase } from "../client";
import { accounts, sessions, twoFactors, users, verifications } from "../schema";
import { LOCK_ADMIN_CLAIM, writeSettingsTx } from "./shared";

export function createPostgresAdminRepository(db: PenriaPostgresDatabase): AdminRepository {
  return {
    setupRequired: async () => {
      const [row] = await db.select({ id: users.id }).from(users).limit(1);
      return !row;
    },
    findById: async (id) => {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row;
    },
    findPrimaryAdmin: async () => {
      const [row] = await db.select().from(users).where(eq(users.role, "admin")).limit(1);
      return row;
    },
    claim: (user, passwordHash, initialSettings) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${LOCK_ADMIN_CLAIM})`);
        const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
        if (existing) {
          throw new Error("Setup is closed");
        }
        if (initialSettings && Object.keys(initialSettings).length > 0) {
          await writeSettingsTx(tx, initialSettings);
        }
        const [created] = await tx
          .insert(users)
          .values({ ...user, emailVerified: true, role: "admin" })
          .returning();
        await tx.insert(accounts).values({
          accountId: created!.id,
          providerId: "credential",
          userId: created!.id,
          password: passwordHash,
        });
        return created!.id;
      }),
    resetAllTwoFactor: () =>
      db.transaction(async (tx) => {
        const deleted = await tx.delete(twoFactors).returning({ id: twoFactors.id });
        const updated = await tx
          .update(users)
          .set({ twoFactorEnabled: false, updatedAt: new Date() })
          .where(eq(users.twoFactorEnabled, true))
          .returning({ id: users.id });
        await tx.delete(sessions);
        await tx
          .delete(verifications)
          .where(
            or(
              like(verifications.identifier, "2fa-%"),
              like(verifications.identifier, "trust-device-%"),
            ),
          );
        return Math.max(deleted.length, updated.length);
      }),
  };
}
