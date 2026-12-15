import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { join, resolve } from "node:path";
import { parseDocument, stringify } from "yaml";
import { type ClientIpHeader, type PenriaConfig, penriaConfigSchema } from "../../../shared/schema";
import type { Settings } from "../db/repositories/types";

export function resolveDataDir(env = process.env) {
  return resolve(env.PENRIA_DATA_DIR ?? "./data");
}

function normalizeClientIp(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let candidate = raw.trim().replace(/^\[|\]$/g, "");
  if (!candidate) return undefined;
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(candidate)) {
    candidate = candidate.slice(7);
  }
  return isIP(candidate) ? candidate : undefined;
}

export function extractTrustedClientIp(
  headers: Headers,
  header: ClientIpHeader,
): string | undefined {
  const raw = headers.get(header);
  if (!raw) return undefined;
  if (header === "x-forwarded-for") {
    // Rightmost non-empty hop is the peer IP appended by our immediate trusted proxy.
    const parts = raw.split(",");
    for (let i = parts.length - 1; i >= 0; i--) {
      const candidate = parts[i]?.trim();
      if (candidate) return normalizeClientIp(candidate);
    }
    return undefined;
  }
  return normalizeClientIp(raw);
}

export interface InferredEnvDrivers {
  database?: "sqlite" | "postgres";
  cache?: "memory" | "redis";
  search?: "minisearch" | "meilisearch";
}

// Single source of truth for inferring drivers when operators set URL-only ENV vars
// (e.g. PENRIA_DATABASE_URL without PENRIA_DATABASE_DRIVER).
export function inferEnvDrivers(env = process.env): InferredEnvDrivers {
  const result: InferredEnvDrivers = {};
  if (env.PENRIA_DATABASE_DRIVER === "sqlite" || env.PENRIA_DATABASE_DRIVER === "postgres") {
    result.database = env.PENRIA_DATABASE_DRIVER;
  } else if (
    env.PENRIA_DATABASE_URL ||
    env.PENRIA_DATABASE_MIGRATION_URL ||
    env.PENRIA_DATABASE_SSL_MODE
  ) {
    result.database = "postgres";
  }

  if (env.PENRIA_CACHE_DRIVER === "memory" || env.PENRIA_CACHE_DRIVER === "redis") {
    result.cache = env.PENRIA_CACHE_DRIVER;
  } else if (env.PENRIA_CACHE_URL) {
    result.cache = "redis";
  }

  if (env.PENRIA_SEARCH_DRIVER === "minisearch" || env.PENRIA_SEARCH_DRIVER === "meilisearch") {
    result.search = env.PENRIA_SEARCH_DRIVER;
  } else if (env.PENRIA_SEARCH_URL || env.PENRIA_SEARCH_API_KEY || env.PENRIA_SEARCH_INDEX_NAME) {
    result.search = "meilisearch";
  }
  return result;
}

const fields = {
  HOST: "server.host",
  PORT: "server.port",
  BASE_URL: "server.baseUrl",
  TRUST_PROXY: "server.trustProxy",
  CLIENT_IP_HEADER: "server.clientIpHeader",
  DATABASE_DRIVER: "database.driver",
  DATABASE_URL: "database.url",
  DATABASE_MIGRATION_URL: "database.migrationUrl",
  DATABASE_SSL_MODE: "database.sslMode",
  CACHE_DRIVER: "cache.driver",
  CACHE_URL: "cache.url",
  SEARCH_DRIVER: "search.driver",
  SEARCH_URL: "search.url",
  SEARCH_API_KEY: "search.apiKey",
  SEARCH_INDEX_NAME: "search.indexName",
  STORAGE_DRIVER: "storage.driver",
  MAX_UPLOAD_SIZE_MB: "storage.maxUploadSizeMb",
  MAX_IMAGE_PIXELS: "storage.maxImagePixels",
  S3_ENDPOINT: "storage.s3.endpoint",
  S3_BUCKET: "storage.s3.bucket",
  S3_REGION: "storage.s3.region",
  S3_ACCESS_KEY_ID: "storage.s3.accessKeyId",
  S3_SECRET_ACCESS_KEY: "storage.s3.secretAccessKey",
  S3_PUBLIC_BASE_URL: "storage.s3.publicBaseUrl",
  AUTH_SECRET: "auth.secret",
  TURNSTILE_SITE_KEY: "auth.turnstile.siteKey",
  TURNSTILE_SECRET_KEY: "auth.turnstile.secretKey",
  SITE_TITLE: "site.title",
  SITE_DESCRIPTION: "site.description",
  SITE_DEFAULT_LOCALE: "site.defaultLocale",
  SITE_LOCKED: "site.locked",
};

export function loadConfig(dataDir: string, env = process.env) {
  let source = "";
  try {
    source = readFileSync(join(dataDir, "penria.config.yaml"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const document = parseDocument(source);
  if (document.errors.length) throw document.errors[0];

  const yamlUrl = document.getIn(["database", "url"]);
  if (
    env.PENRIA_DATABASE_URL &&
    !env.PENRIA_DATABASE_MIGRATION_URL &&
    document.getIn(["database", "migrationUrl"]) !== undefined &&
    (typeof yamlUrl !== "string" || env.PENRIA_DATABASE_URL.trim() !== yamlUrl.trim())
  ) {
    document.deleteIn(["database", "migrationUrl"]);
  }

  for (const [key, path] of Object.entries(fields)) {
    const raw = env[`PENRIA_${key}`];
    if (raw === undefined) continue;
    let value: string | number | boolean = raw;
    if (["PORT", "MAX_UPLOAD_SIZE_MB", "MAX_IMAGE_PIXELS"].includes(key)) value = Number(raw);
    if (["TRUST_PROXY", "SITE_LOCKED"].includes(key) && /^(true|false)$/.test(raw))
      value = raw === "true";
    if (key === "CLIENT_IP_HEADER") value = raw.trim().toLowerCase();
    document.setIn(path.split("."), value);
  }

  // ENV always takes precedence over YAML, including drivers inferred from URL-only ENV vars.
  const inferred = inferEnvDrivers(env);
  if (!env.PENRIA_DATABASE_DRIVER && inferred.database) {
    document.setIn(["database", "driver"], inferred.database);
  }
  if (!env.PENRIA_CACHE_DRIVER && inferred.cache) {
    document.setIn(["cache", "driver"], inferred.cache);
  }
  if (!env.PENRIA_SEARCH_DRIVER && inferred.search) {
    document.setIn(["search", "driver"], inferred.search);
  }

  return penriaConfigSchema.parse(document.toJS() ?? {});
}

export function exportSanitizedSiteYaml({
  locked,
  title,
  description,
  defaultLocale,
  head,
}: PenriaConfig["site"] | Settings) {
  return stringify({
    site: penriaConfigSchema.shape.site.parse({ locked, title, description, defaultLocale, head }),
  });
}
