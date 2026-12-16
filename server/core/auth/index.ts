import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { type BetterAuthOptions, type BetterAuthPlugin, betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { ulid } from "ulid";
import type { PenriaPostgresDatabase } from "../db/postgres/client";
import * as pgAuthSchema from "../db/postgres/schema";
import type { PenriaDatabase } from "../db/sqlite/client";
import * as sqliteAuthSchema from "../db/sqlite/schema";
import type { CacheProvider } from "../providers/cache/types";

export const CLIENT_IP_HEADER = "x-penria-client-ip";
const AUTH_STORAGE_PREFIX = "auth:";

export function createAuthSecondaryStorage(
  cache: CacheProvider,
): NonNullable<BetterAuthOptions["secondaryStorage"]> {
  return {
    async get(key) {
      return (await cache.get<string>(`${AUTH_STORAGE_PREFIX}${key}`)) ?? null;
    },
    async getAndDelete(key) {
      return (await cache.getAndDelete<string>(`${AUTH_STORAGE_PREFIX}${key}`)) ?? null;
    },
    async increment(key, ttl) {
      return cache.incr(`${AUTH_STORAGE_PREFIX}${key}`, 1, Math.max(1, ttl) * 1000);
    },
    async set(key, value, ttl) {
      await cache.set(
        `${AUTH_STORAGE_PREFIX}${key}`,
        value,
        ttl !== undefined ? Math.max(1, ttl) * 1000 : undefined,
      );
    },
    async delete(key) {
      await cache.del(`${AUTH_STORAGE_PREFIX}${key}`);
    },
  };
}

export function createPenriaAuth({
  db,
  dialect = "sqlite",
  secret,
  baseUrl,
  appName = "Penria",
  extraPlugins = [],
  secondaryStorage,
}: {
  db: PenriaDatabase | PenriaPostgresDatabase;
  dialect?: "sqlite" | "postgres";
  secret: string;
  baseUrl: string;
  appName?: string;
  extraPlugins?: BetterAuthPlugin[];
  secondaryStorage?: BetterAuthOptions["secondaryStorage"];
}) {
  const parsedBase = new URL(baseUrl);
  const rpID = parsedBase.hostname;
  const rpName = appName.trim() || "Penria";
  const authSchema = dialect === "postgres" ? pgAuthSchema : sqliteAuthSchema;
  const tables = {
    users: authSchema.users,
    accounts: authSchema.accounts,
    sessions: authSchema.sessions,
    verifications: authSchema.verifications,
    twoFactors: authSchema.twoFactors,
    passkeys: authSchema.passkeys,
  };

  return betterAuth({
    appName: rpName,
    baseURL: baseUrl,
    secret,
    database: drizzleAdapter(db as never, {
      provider: dialect === "postgres" ? "pg" : "sqlite",
      schema: tables,
      usePlural: true,
    }),
    advanced: {
      database: { generateId: () => ulid() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    user: {
      additionalFields: {
        role: { type: "string", input: false, defaultValue: "user" },
      },
    },
    emailAndPassword: { enabled: true, disableSignUp: true },
    rateLimit: { enabled: true },
    ...(secondaryStorage ? { secondaryStorage } : {}),
    plugins: [
      twoFactor({
        issuer: rpName,
      }),
      passkey({
        rpID,
        rpName,
        origin: parsedBase.origin,
        authenticatorSelection: {
          userVerification: "required",
        },
      }),
      ...extraPlugins,
    ],
  });
}

const activePasswordRotations = new Set<string>();

export async function runWithPasswordRotationLock<T>(
  userId: string,
  fn: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  if (activePasswordRotations.has(userId)) return { ok: false };
  activePasswordRotations.add(userId);
  try {
    return { ok: true, value: await fn() };
  } finally {
    activePasswordRotations.delete(userId);
  }
}
