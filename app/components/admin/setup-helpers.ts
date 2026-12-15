import { type Locale, t, tf } from "#shared/i18n";
import type {
  OpenSetupState,
  PostgresConnectionInput,
  SetupCompleteInput,
  SetupProbeStatus,
  SetupTestConnectionInput,
  SetupTestConnectionResponse,
  SslMode,
} from "#shared/schema";
import { meilisearchUrlSchema, postgresHostSchema } from "#shared/schema";
import type { FeedbackTone } from "~/composables/useAdminLocale";
import { isValidSchemeUrl } from "./format";

export type ServiceKey = "database" | "cache" | "search";
export const SERVICE_KEYS: readonly ServiceKey[] = ["database", "cache", "search"];
export const DEFAULT_POSTGRES_PORT = "5432";
export const DEFAULT_MEILISEARCH_INDEX = "penria_posts";
export const SSL_MODES: readonly SslMode[] = [
  "disable",
  "prefer",
  "require",
  "verify-ca",
  "verify-full",
];

type LocalProbeState = "untested" | "testing" | SetupProbeStatus;
export type ExistingSiteInfo = NonNullable<SetupTestConnectionResponse["existingSite"]>;

interface DatabaseServiceForm {
  driver: "builtIn" | "external";
  method: "url" | "fields";
  url: string;
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  ssl: SslMode;
  probe: LocalProbeState;
  latencyMs: number | null;
  existingSite: ExistingSiteInfo | null;
  revision: number;
}

interface CacheServiceForm {
  driver: "builtIn" | "external";
  url: string;
  probe: LocalProbeState;
  latencyMs: number | null;
  revision: number;
}

interface SearchServiceForm {
  driver: "builtIn" | "external";
  url: string;
  apiKey: string;
  indexName: string;
  probe: LocalProbeState;
  latencyMs: number | null;
  revision: number;
}

export interface ServicesFormState {
  database: DatabaseServiceForm;
  cache: CacheServiceForm;
  search: SearchServiceForm;
}

export interface SiteFormState {
  name: string;
  tagline: string;
  defaultLocale: Locale;
  baseUrl: string;
  adminName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

function detectFallbackBaseUrl(detectedBaseUrl: string): string {
  const trimmed = detectedBaseUrl.trim();
  if (trimmed) return trimmed;
  if (typeof window !== "undefined" && ["http:", "https:"].includes(window.location.protocol)) {
    return window.location.origin;
  }
  return "";
}

function isEnvExternalService(state: OpenSetupState, key: ServiceKey): boolean {
  if (!state.lockedByEnv[key]) return false;
  if (key === "database") return state.envDrivers.database === "postgres";
  if (key === "cache") return state.envDrivers.cache === "redis";
  return state.envDrivers.search === "meilisearch";
}

function isUserExternalService(
  setupState: OpenSetupState,
  services: ServicesFormState,
  key: ServiceKey,
): boolean {
  return !setupState.lockedByEnv[key] && services[key].driver === "external";
}

export function isServiceExternal(
  setupState: OpenSetupState,
  services: ServicesFormState,
  key: ServiceKey,
): boolean {
  return isEnvExternalService(setupState, key) || isUserExternalService(setupState, services, key);
}

/** Database is always probed (both built-in SQLite and external/ENV Postgres); cache/search when external. */
export function serviceNeedsProbe(
  setupState: OpenSetupState,
  services: ServicesFormState,
  key: ServiceKey,
): boolean {
  if (key === "database") return true;
  return isServiceExternal(setupState, services, key);
}

export function hasAnyUserExternalService(
  setupState: OpenSetupState,
  services: ServicesFormState,
): boolean {
  return SERVICE_KEYS.some((key) => isUserExternalService(setupState, services, key));
}

export function isPassingProbeStatus(key: ServiceKey, probe: LocalProbeState): boolean {
  if (key === "database") {
    return (
      probe === "empty" || probe === "existing_penria_admin" || probe === "existing_penria_no_users"
    );
  }
  if (key === "cache") return probe === "connected";
  return probe === "connected" || probe === "reachable_missing_index";
}

export function isErrorProbeStatus(probe: LocalProbeState): boolean {
  return (
    probe === "existing_penria_non_admin_users" ||
    probe === "foreign_or_incompatible" ||
    probe === "timeout" ||
    probe === "auth_failed" ||
    probe === "unreachable" ||
    probe === "blocked_host" ||
    probe === "permission_denied" ||
    probe === "invalid_config"
  );
}

/** Strictly bound to the currently selected database's probe classification (SQLite or Postgres). */
export function shouldReuseExistingSite(services: ServicesFormState): boolean {
  return (
    services.database.probe === "existing_penria_admin" && services.database.existingSite !== null
  );
}

/** Strictly bound to the currently probed database — never ORs local SQLite state onto PostgreSQL. */
export function hasSelectedDbTwoFactor(services: ServicesFormState): boolean {
  return Boolean(shouldReuseExistingSite(services) && services.database.existingSite?.hasTwoFactor);
}

export function getEffectiveDriverLabel(
  locale: Locale,
  setupState: OpenSetupState,
  services: ServicesFormState,
  key: ServiceKey,
  withBuiltInSuffix = false,
): string {
  const external = isServiceExternal(setupState, services, key);
  if (key === "database") {
    return external
      ? t(locale, "setupDriverPostgres")
      : t(locale, withBuiltInSuffix ? "setupDriverSqliteDefault" : "setupDriverSqlite");
  }
  if (key === "cache") {
    return external
      ? t(locale, "setupDriverRedis")
      : t(locale, withBuiltInSuffix ? "setupDriverMemoryDefault" : "setupDriverMemory");
  }
  return external
    ? t(locale, "setupDriverMeilisearch")
    : t(locale, withBuiltInSuffix ? "setupDriverMiniSearchDefault" : "setupDriverMiniSearch");
}

export function createInitialServicesState(): ServicesFormState {
  return {
    database: {
      driver: "builtIn",
      method: "url",
      url: "",
      host: "",
      port: DEFAULT_POSTGRES_PORT,
      database: "",
      user: "",
      password: "",
      ssl: "prefer",
      probe: "untested",
      latencyMs: null,
      existingSite: null,
      revision: 0,
    },
    cache: {
      driver: "builtIn",
      url: "",
      probe: "untested",
      latencyMs: null,
      revision: 0,
    },
    search: {
      driver: "builtIn",
      url: "",
      apiKey: "",
      indexName: DEFAULT_MEILISEARCH_INDEX,
      probe: "untested",
      latencyMs: null,
      revision: 0,
    },
  };
}

export function invalidateAllProbes(prev: ServicesFormState): ServicesFormState {
  return {
    database: {
      ...prev.database,
      probe: "untested",
      latencyMs: null,
      existingSite: null,
      revision: prev.database.revision + 1,
    },
    cache: {
      ...prev.cache,
      probe: "untested",
      latencyMs: null,
      revision: prev.cache.revision + 1,
    },
    search: {
      ...prev.search,
      probe: "untested",
      latencyMs: null,
      revision: prev.search.revision + 1,
    },
  };
}

export function createInitialSiteState(
  setupState: OpenSetupState,
  initialLocale: Locale,
): SiteFormState {
  return {
    name: "",
    tagline: "",
    defaultLocale: initialLocale,
    baseUrl: detectFallbackBaseUrl(setupState.detectedBaseUrl),
    adminName: "",
    email: "",
    password: "",
    confirmPassword: "",
  };
}

function isValidPort(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (!/^\d+$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return num >= 1 && num <= 65535;
}

function buildDatabaseConfig(db: DatabaseServiceForm): PostgresConnectionInput {
  if (db.method === "url") {
    return { driver: "postgres", url: db.url.trim() };
  }
  return {
    driver: "postgres",
    host: db.host.trim(),
    port: db.port.trim() ? Number(db.port.trim()) : Number(DEFAULT_POSTGRES_PORT),
    database: db.database.trim(),
    user: db.user.trim(),
    password: db.password,
    sslMode: db.ssl,
  };
}

export function buildProbeRequest(
  key: ServiceKey,
  token: string,
  setupState: OpenSetupState,
  services: ServicesFormState,
): SetupTestConnectionInput {
  if (setupState.lockedByEnv[key]) {
    return { service: key, token, useEnv: true } as SetupTestConnectionInput;
  }
  if (key === "database") {
    return {
      service: "database",
      token,
      config:
        services.database.driver === "external"
          ? buildDatabaseConfig(services.database)
          : { driver: "sqlite" },
    };
  }
  if (key === "cache") {
    return {
      service: "cache",
      token,
      config: { driver: "redis", url: services.cache.url.trim() },
    };
  }
  return {
    service: "search",
    token,
    config: {
      driver: "meilisearch",
      url: services.search.url.trim(),
      ...(services.search.apiKey.trim() ? { apiKey: services.search.apiKey.trim() } : {}),
      indexName: services.search.indexName.trim() || DEFAULT_MEILISEARCH_INDEX,
    },
  };
}

export function formatMaskedServiceEndpoint(key: ServiceKey, services: ServicesFormState): string {
  if (key === "database") {
    const db = services.database;
    if (db.method === "fields") {
      return `${db.host.trim()}:${db.port.trim() || DEFAULT_POSTGRES_PORT}`;
    }
    try {
      const parsed = new URL(db.url.trim());
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return "postgresql://";
    }
  }
  const rawUrl = key === "cache" ? services.cache.url.trim() : services.search.url.trim();
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return key === "cache" ? "redis://" : "https://";
  }
}

export function getServiceStampInfo(
  locale: Locale,
  setupState: OpenSetupState,
  services: ServicesFormState,
  key: ServiceKey,
): { label: string; tone?: FeedbackTone } {
  const envManaged = setupState.lockedByEnv[key];
  const external = isServiceExternal(setupState, services, key);
  const probe = services[key].probe;
  const latency = services[key].latencyMs;

  if (probe === "testing") {
    return { label: t(locale, "setupStampTesting"), tone: "info" };
  }
  if (probe === "existing_penria_admin") {
    return { label: t(locale, "setupStampExistingSite"), tone: "warning" };
  }
  if (probe === "existing_penria_no_users") {
    return {
      label: tf(locale, "setupStampAvailableLatency", { latency: latency ?? 0 }),
      tone: "warning",
    };
  }
  if (isPassingProbeStatus(key, probe)) {
    return {
      label:
        latency !== null
          ? tf(locale, "setupStampAvailableLatency", { latency })
          : t(locale, "setupStampAvailable"),
      tone: "success",
    };
  }
  if (isErrorProbeStatus(probe)) {
    return { label: t(locale, "setupStampFailed"), tone: "error" };
  }
  if (envManaged) {
    return { label: t(locale, "setupEnvLocked"), tone: "warning" };
  }
  if (!external) {
    return { label: t(locale, "setupStampDefault") };
  }
  return { label: t(locale, "setupStampExternal") };
}

export function getProbeFeedback(
  locale: Locale,
  services: ServicesFormState,
  key: ServiceKey,
): { tone: FeedbackTone; message: string } | null {
  const probe = services[key].probe;
  if (probe === "untested" || probe === "testing") return null;
  const latency = services[key].latencyMs ?? 0;

  switch (probe) {
    case "empty":
      return { tone: "success", message: tf(locale, "setupProbeEmpty", { latency }) };
    case "existing_penria_admin": {
      const site = services.database.existingSite;
      return {
        tone: "warning",
        message: tf(locale, "setupProbeExistingAdmin", {
          title: site?.title || "Penria",
          posts: site?.postCount ?? 0,
          admins: site?.adminCount ?? 0,
        }),
      };
    }
    case "existing_penria_no_users":
      return { tone: "warning", message: tf(locale, "setupProbeExistingNoUsers", { latency }) };
    case "existing_penria_non_admin_users":
      return { tone: "error", message: t(locale, "setupProbeExistingNonAdmin") };
    case "foreign_or_incompatible":
      return { tone: "error", message: t(locale, "setupProbeForeign") };
    case "connected":
      return { tone: "success", message: tf(locale, "setupProbeConnected", { latency }) };
    case "reachable_missing_index":
      return {
        tone: "success",
        message: tf(locale, "setupProbeReachableMissingIndex", { latency }),
      };
    case "timeout":
      return { tone: "error", message: t(locale, "setupProbeTimeout") };
    case "auth_failed":
      return { tone: "error", message: t(locale, "setupProbeAuthFailed") };
    case "unreachable":
      return { tone: "error", message: t(locale, "setupProbeUnreachable") };
    case "blocked_host":
      return { tone: "error", message: t(locale, "setupProbeBlockedHost") };
    case "permission_denied":
      return { tone: "error", message: t(locale, "setupProbePermissionDenied") };
    case "invalid_config":
      return { tone: "error", message: t(locale, "setupProbeInvalidConfig") };
  }
}

export function validateServiceConfig(
  key: ServiceKey,
  setupState: OpenSetupState,
  services: ServicesFormState,
): { valid: boolean; focusId?: string } {
  if (setupState.lockedByEnv[key]) return { valid: true };
  if (key === "database") {
    const db = services.database;
    if (db.driver !== "external") return { valid: true };
    if (db.method === "url") {
      return isValidSchemeUrl(db.url, ["postgresql:", "postgres:"])
        ? { valid: true }
        : { valid: false, focusId: "setup-db-url" };
    }
    if (!postgresHostSchema.safeParse(db.host).success)
      return { valid: false, focusId: "setup-db-host" };
    if (!isValidPort(db.port)) return { valid: false, focusId: "setup-db-port" };
    if (!db.database.trim()) return { valid: false, focusId: "setup-db-name" };
    if (!db.user.trim()) return { valid: false, focusId: "setup-db-user" };
    if (!db.password) return { valid: false, focusId: "setup-db-password" };
    return { valid: true };
  }
  if (key === "cache") {
    if (services.cache.driver !== "external") return { valid: true };
    return isValidSchemeUrl(services.cache.url, ["redis:", "rediss:"])
      ? { valid: true }
      : { valid: false, focusId: "setup-cache-url" };
  }
  if (services.search.driver !== "external") return { valid: true };
  return meilisearchUrlSchema.safeParse(services.search.url).success
    ? { valid: true }
    : { valid: false, focusId: "setup-search-url" };
}

export function buildCompletePayload(params: {
  token: string;
  setupState: OpenSetupState;
  services: ServicesFormState;
  site: SiteFormState;
  authSecret: string;
}): SetupCompleteInput {
  const { token, setupState, services, site, authSecret } = params;
  const reuse = shouldReuseExistingSite(services);

  const database: SetupCompleteInput["infrastructure"]["database"] = setupState.lockedByEnv.database
    ? { driver: "env" }
    : services.database.driver === "external"
      ? buildDatabaseConfig(services.database)
      : { driver: "sqlite" };

  const cache: SetupCompleteInput["infrastructure"]["cache"] = setupState.lockedByEnv.cache
    ? { driver: "env" }
    : services.cache.driver === "external"
      ? { driver: "redis", url: services.cache.url.trim() }
      : { driver: "memory" };

  const search: SetupCompleteInput["infrastructure"]["search"] = setupState.lockedByEnv.search
    ? { driver: "env" }
    : services.search.driver === "external"
      ? {
          driver: "meilisearch",
          url: services.search.url.trim(),
          ...(services.search.apiKey.trim() ? { apiKey: services.search.apiKey.trim() } : {}),
          indexName: services.search.indexName.trim() || DEFAULT_MEILISEARCH_INDEX,
        }
      : { driver: "minisearch" };

  const trimmedSecret = authSecret.trim();
  const trimmedBaseUrl = site.baseUrl.trim();

  return {
    token,
    infrastructure: { database, cache, search },
    ...(reuse
      ? !setupState.lockedByEnv.baseUrl && trimmedBaseUrl
        ? { baseUrl: trimmedBaseUrl }
        : {}
      : {
          site: {
            title: site.name.trim(),
            ...(site.tagline.trim() ? { description: site.tagline.trim() } : {}),
            defaultLocale: site.defaultLocale,
            baseUrl: trimmedBaseUrl,
          },
          admin: {
            name: site.adminName.trim(),
            email: site.email.trim(),
            password: site.password,
          },
        }),
    ...(!setupState.lockedByEnv.authSecret && trimmedSecret ? { authSecret: trimmedSecret } : {}),
  };
}
