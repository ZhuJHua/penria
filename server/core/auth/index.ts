import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { twoFactor } from "better-auth/plugins";
import { ulid } from "ulid";
import type { PenriaPostgresDatabase } from "../db/postgres/client";
import * as pgAuthSchema from "../db/postgres/schema";
import type { PenriaDatabase } from "../db/sqlite/client";
import * as sqliteAuthSchema from "../db/sqlite/schema";

const BEARER_PATTERN = /^Bearer\s+(penria_[A-Za-z0-9_-]+)$/i;

export const CLIENT_IP_HEADER = "x-penria-client-ip";

export function isPenriaBearer(authorization: string | null): boolean {
  return authorization !== null && BEARER_PATTERN.test(authorization);
}

export function createPenriaAuth({
  db,
  dialect = "sqlite",
  secret,
  baseUrl,
  appName = "Penria",
  extraPlugins = [],
}: {
  db: PenriaDatabase | PenriaPostgresDatabase;
  dialect?: "sqlite" | "postgres";
  secret: string;
  baseUrl: string;
  appName?: string;
  extraPlugins?: BetterAuthPlugin[];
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
    apikeys: authSchema.apikeys,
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
        preferredLocale: { type: "string", input: false, defaultValue: "zh-CN" },
      },
    },
    emailAndPassword: { enabled: true, disableSignUp: true },
    rateLimit: { enabled: true },
    plugins: [
      apiKey({
        defaultPrefix: "penria_",
        rateLimit: { enabled: true, timeWindow: 60_000, maxRequests: 300 },
        permissions: { defaultPermissions: { posts: ["read", "write"], media: ["write"] } },
      }),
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

type VerifiedKey = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createPenriaAuth>["api"]["verifyApiKey"]>>["key"]
>;

export type ApiKeyVerification =
  | { ok: true; key: VerifiedKey }
  | { ok: false; status: 401 | 403 }
  | { ok: false; status: 429; retryAfter: number };

export async function verifyBearerApiKey(
  auth: ReturnType<typeof createPenriaAuth>,
  authorization: string | null,
  permissions?: Record<string, string[]>,
): Promise<ApiKeyVerification> {
  const key = authorization?.match(BEARER_PATTERN)?.[1];
  if (!key) return { ok: false, status: 401 };
  const result = await auth.api.verifyApiKey({ body: { key, permissions } });
  if (result.valid && result.key) return { ok: true, key: result.key };
  if (result.error?.code === "INSUFFICIENT_API_KEY_PERMISSIONS") return { ok: false, status: 403 };
  if (result.error?.code === "RATE_LIMITED") {
    const details = (result.error as { details?: { tryAgainIn?: number } }).details;
    const retryAfter = Math.max(1, Math.ceil((details?.tryAgainIn ?? 1000) / 1000));
    return { ok: false, status: 429, retryAfter };
  }
  return { ok: false, status: 401 };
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
