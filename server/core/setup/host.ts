import { timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type OpenSetupState,
  type PenriaConfig,
  type SetupCompleteInput,
  type SetupCompleteResponse,
  type SetupTestConnectionInput,
  type SetupTestConnectionResponse,
  setupTestConnectionSchema,
} from "../../../shared/schema";
import {
  type BootstrapOptions,
  bootstrapPenria,
  ensureSecretFile,
  type PenriaRuntime,
} from "../bootstrap";
import { loadConfig, resolveDataDir } from "../config";
import { defaultPostgresMigrationsFolder } from "../db/postgres/client";
import { defaultMigrationsFolder } from "../db/sqlite/client";
import { SetupError } from "../errors";
import type { SearchStatus } from "../providers/search/types";
import { executeCompleteSetup } from "./complete";
import { detectEnvLocks } from "./config-writer";
import { hasValidSecretFile } from "./infrastructure";
import { inspectPostgresDatabase, inspectSqliteDatabase, probeSetupService } from "./probe";
import type { DnsLookupFn } from "./ssrf";

const MAX_CONCURRENT_PROBES = 3;

export interface PenriaHealthSnapshot {
  ok: boolean;
  db: boolean;
  migrationsReady: boolean;
  search: SearchStatus | "disabled";
  setupRequired: boolean;
  mode: "setup" | "active";
}

export interface PenriaHostOptions extends BootstrapOptions {
  dnsLookup?: DnsLookupFn;
  probeTimeoutMs?: number;
}

export interface PenriaHost {
  readonly dataDir: string;
  readonly tokenPath: string;
  getMode(): "setup" | "active";
  isSetupRequired(): boolean;
  getConfig(): PenriaConfig;
  getRuntime(): PenriaRuntime | null;
  requireRuntime(): PenriaRuntime;
  getSetupState(detectedBaseUrl?: string): OpenSetupState;
  verifySetupToken(token: string): void;
  testConnection(rawInput: SetupTestConnectionInput): Promise<SetupTestConnectionResponse>;
  completeSetup(
    rawInput: SetupCompleteInput,
    context?: { fallbackBaseUrl?: string },
  ): Promise<{
    response: SetupCompleteResponse;
    runtime: PenriaRuntime;
  }>;
  health(): Promise<PenriaHealthSnapshot>;
  shutdown(): Promise<void>;
}

function readTokenSafe(tokenPath: string): string | null {
  try {
    const value = readFileSync(tokenPath, "utf8").trim();
    return value || null;
  } catch {
    return null;
  }
}

function compareToken(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

async function shouldBootActive(
  dataDir: string,
  env: NodeJS.ProcessEnv,
  probeTimeoutMs: number,
): Promise<boolean> {
  const { database, auth } = loadConfig(dataDir, env);
  if (database.driver === "postgres" && !database.url) {
    throw new SetupError("invalid_config", 503, "PostgreSQL requires a database URL");
  }
  const probe =
    database.driver === "sqlite"
      ? inspectSqliteDatabase(join(dataDir, "penria.db"), defaultMigrationsFolder(env))
      : await inspectPostgresDatabase(
          { url: database.url!, migrationUrl: database.migrationUrl, sslMode: database.sslMode },
          { timeoutMs: probeTimeoutMs, migrationsFolder: defaultPostgresMigrationsFolder(env) },
        );
  if (probe.status === "existing_penria_admin") {
    return (
      !probe.existingSite?.hasTwoFactor ||
      env.PENRIA_RESET_2FA === "true" ||
      Boolean(auth.secret?.trim()) ||
      hasValidSecretFile(dataDir)
    );
  }
  if (probe.status === "empty" || probe.status === "existing_penria_no_users") {
    return Boolean(env.PENRIA_ADMIN_EMAIL && env.PENRIA_ADMIN_PASSWORD);
  }
  throw new SetupError("probe_failed", 503, `Database startup check failed (${probe.status})`, {
    service: "database",
    status: probe.status,
  });
}

export async function createPenriaHost(options: PenriaHostOptions = {}): Promise<PenriaHost> {
  const env = options.env ?? process.env;
  const dataDir = options.dataDir ?? resolveDataDir(env);
  const tokenPath = join(dataDir, ".setup-token");
  const probeTimeoutMs = options.probeTimeoutMs ?? 5_000;

  let mode: "setup" | "active" = "setup";
  let runtime: PenriaRuntime | null = null;
  let commitInFlight = false;
  let activeProbes = 0;

  const bootActive = await shouldBootActive(dataDir, env, probeTimeoutMs);
  if (bootActive) {
    runtime = await bootstrapPenria({ ...options, dataDir, env });
    mode = "active";
  } else {
    // Setup-Only Mode: create dataDir and .setup-token (0600), NEVER create penria.db or start timers.
    mkdirSync(dataDir, { recursive: true });
    ensureSecretFile(tokenPath, () =>
      console.log(`Penria setup required. Read the one-time token from ${tokenPath}`),
    );
  }

  function assertSetupOpen() {
    if (mode !== "setup") {
      throw new SetupError("setup_closed", 403, "Setup is already completed");
    }
  }

  function verifySetupToken(token: string) {
    assertSetupOpen();
    const expected = readTokenSafe(tokenPath);
    if (!expected || !compareToken(expected, token)) {
      throw new SetupError("invalid_token", 401, "Invalid setup token");
    }
  }

  return {
    dataDir,
    tokenPath,
    getMode: () => mode,
    isSetupRequired: () => mode === "setup",
    getConfig: () => (runtime ? runtime.config : loadConfig(dataDir, env)),
    getRuntime: () => runtime,
    requireRuntime: () => {
      if (!runtime) {
        throw new SetupError("setup_closed", 503, "Penria setup has not completed yet");
      }
      return runtime;
    },
    getSetupState(detectedBaseUrl?: string): OpenSetupState {
      assertSetupOpen();
      const { lockedByEnv, envDrivers } = detectEnvLocks(env);
      const cfg = loadConfig(dataDir, env);
      const effectiveBaseUrl = lockedByEnv.baseUrl
        ? (env.PENRIA_BASE_URL ?? "http://localhost:3000")
        : (detectedBaseUrl ?? cfg.server.baseUrl);
      let existingTwoFactor: boolean | undefined;
      if (cfg.database.driver === "sqlite") {
        const sqlitePath = join(dataDir, "penria.db");
        if (existsSync(sqlitePath)) {
          const localProbe = inspectSqliteDatabase(sqlitePath, defaultMigrationsFolder(env));
          if (localProbe.existingSite) {
            existingTwoFactor = localProbe.existingSite.hasTwoFactor;
          }
        }
      }
      const existingAuthSecretPresent =
        lockedByEnv.authSecret || Boolean(cfg.auth.secret?.trim()) || hasValidSecretFile(dataDir);
      return {
        setupRequired: true,
        tokenHintPath: tokenPath,
        detectedBaseUrl: effectiveBaseUrl,
        lockedByEnv,
        envDrivers,
        ...(existingTwoFactor !== undefined ? { existingTwoFactor } : {}),
        existingAuthSecretPresent,
      };
    },
    verifySetupToken,
    async testConnection(rawInput: SetupTestConnectionInput): Promise<SetupTestConnectionResponse> {
      const input = setupTestConnectionSchema.parse(rawInput);
      verifySetupToken(input.token);
      if (activeProbes >= MAX_CONCURRENT_PROBES) {
        throw new SetupError(
          "rate_limited",
          429,
          "Too many concurrent connection tests in progress",
          { retryAfter: 2, retryAfterSeconds: 2 },
        );
      }
      activeProbes++;
      try {
        return await probeSetupService(input, {
          dataDir,
          env,
          timeoutMs: probeTimeoutMs,
          lookup: options.dnsLookup,
        });
      } finally {
        activeProbes--;
      }
    },
    async completeSetup(rawInput: SetupCompleteInput, context?: { fallbackBaseUrl?: string }) {
      assertSetupOpen();
      if (commitInFlight) {
        throw new SetupError("setup_in_progress", 409, "Setup completion is already in progress");
      }
      commitInFlight = true;
      try {
        return await executeCompleteSetup({
          rawInput,
          fallbackBaseUrl: context?.fallbackBaseUrl,
          dataDir,
          tokenPath,
          env,
          probeTimeoutMs,
          dnsLookup: options.dnsLookup,
          bootstrapOptions: options,
          verifySetupToken,
          onActivated: (booted) => {
            runtime = booted;
            mode = "active";
          },
        });
      } finally {
        commitInFlight = false;
      }
    },
    async health(): Promise<PenriaHealthSnapshot> {
      if (!runtime) {
        return {
          ok: true,
          db: false,
          migrationsReady: false,
          search: "disabled",
          setupRequired: true,
          mode: "setup",
        };
      }
      return runtime.health();
    },
    async shutdown() {
      if (runtime) {
        await runtime.shutdown();
      }
    },
  };
}
