import { randomBytes } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseDocument } from "yaml";
import type { PenriaConfig, SslMode } from "../../../shared/schema";
import {
  type InferredEnvDrivers,
  inferEnvDrivers,
  loadConfig,
  parseConfigDocument,
} from "../config";

export interface EnvLockState {
  lockedByEnv: {
    database: boolean;
    search: boolean;
    baseUrl: boolean;
    authSecret: boolean;
  };
  envDrivers: InferredEnvDrivers;
}

export function detectEnvLocks(env = process.env): EnvLockState {
  const database = Boolean(
    env.PENRIA_DATABASE_DRIVER ||
      env.PENRIA_DATABASE_URL ||
      env.PENRIA_DATABASE_MIGRATION_URL ||
      env.PENRIA_DATABASE_SSL_MODE,
  );
  const search = Boolean(
    env.PENRIA_SEARCH_DRIVER ||
      env.PENRIA_SEARCH_URL ||
      env.PENRIA_SEARCH_API_KEY ||
      env.PENRIA_SEARCH_INDEX_NAME,
  );
  const baseUrl = Boolean(env.PENRIA_BASE_URL);
  const authSecret = Boolean(env.PENRIA_AUTH_SECRET);

  return {
    lockedByEnv: { database, search, baseUrl, authSecret },
    envDrivers: inferEnvDrivers(env),
  };
}

export function atomicWriteFileSync(targetPath: string, content: string, mode = 0o600): void {
  const dir = dirname(targetPath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.penria-tmp-${process.pid}-${randomBytes(6).toString("hex")}`);
  let fd: number | undefined;
  try {
    fd = openSync(tmpPath, "wx", mode);
    const buf = Buffer.from(content, "utf8");
    let offset = 0;
    while (offset < buf.length) {
      offset += writeSync(fd, buf, offset, buf.length - offset);
    }
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, targetPath);
    try {
      const dirFd = openSync(dir, "r");
      try {
        fsyncSync(dirFd);
      } finally {
        closeSync(dirFd);
      }
    } catch {
      // Directory fsync is best-effort (some container overlay filesystems reject it).
    }
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {}
    }
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

export interface SetupConfigPatch {
  baseUrl?: string;
  database?: { driver: "sqlite" } | { driver: "postgres"; url: string; sslMode?: SslMode };
  search?:
    | { driver: "minisearch" }
    | { driver: "meilisearch"; url: string; apiKey?: string; indexName: string };
  site?: {
    title: string;
    description?: string;
    defaultLocale: "zh-CN" | "en";
  };
  clearYamlAuthSecret?: boolean;
}

export function writeSetupConfigYaml(
  dataDir: string,
  patch: SetupConfigPatch,
  env = process.env,
  onWritten?: () => void,
): PenriaConfig {
  const configPath = join(dataDir, "penria.config.yaml");
  const { lockedByEnv } = detectEnvLocks(env);

  let source = "";
  try {
    source = readFileSync(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const document = parseDocument(source);
  if (document.errors.length) throw document.errors[0];

  // Never persist ENV-locked fields/secrets to disk.
  if (!lockedByEnv.baseUrl && patch.baseUrl) {
    document.setIn(["server", "baseUrl"], patch.baseUrl);
  }
  if (!lockedByEnv.database && patch.database) {
    if (patch.database.driver === "sqlite") {
      document.setIn(["database"], { driver: "sqlite" });
    } else {
      const existingUrl =
        document.getIn(["database", "driver"]) === "postgres"
          ? document.getIn(["database", "url"])
          : undefined;
      const existingMigrationUrl =
        typeof existingUrl === "string" && existingUrl.trim() === patch.database.url.trim()
          ? document.getIn(["database", "migrationUrl"])
          : undefined;
      document.setIn(["database"], {
        driver: "postgres",
        url: patch.database.url,
        ...(typeof existingMigrationUrl === "string" && existingMigrationUrl.trim()
          ? { migrationUrl: existingMigrationUrl }
          : {}),
        ...(patch.database.sslMode ? { sslMode: patch.database.sslMode } : {}),
      });
    }
  }
  if (!lockedByEnv.search && patch.search) {
    if (patch.search.driver === "minisearch") {
      document.setIn(["search"], { driver: "minisearch" });
    } else {
      document.setIn(["search"], {
        driver: "meilisearch",
        url: patch.search.url,
        ...(patch.search.apiKey ? { apiKey: patch.search.apiKey } : {}),
        indexName: patch.search.indexName,
      });
    }
  }
  if (patch.site) {
    if (!env.PENRIA_SITE_TITLE) document.setIn(["site", "title"], patch.site.title);
    if (!env.PENRIA_SITE_DESCRIPTION && patch.site.description !== undefined) {
      document.setIn(["site", "description"], patch.site.description);
    }
    if (!env.PENRIA_SITE_DEFAULT_LOCALE) {
      document.setIn(["site", "defaultLocale"], patch.site.defaultLocale);
    }
  }

  if (!lockedByEnv.authSecret && patch.clearYamlAuthSecret && document.hasIn(["auth", "secret"])) {
    document.deleteIn(["auth", "secret"]);
    const authSection = document.getIn(["auth"], true);
    if (
      authSection &&
      typeof authSection === "object" &&
      "items" in authSection &&
      Array.isArray(authSection.items) &&
      authSection.items.length === 0
    ) {
      document.deleteIn(["auth"]);
    }
  }

  // Validate YAML payload alone before committing to disk.
  parseConfigDocument(document);
  atomicWriteFileSync(configPath, document.toString(), 0o600);
  onWritten?.();
  return loadConfig(dataDir, env);
}

export function writeSecretFileAtomic(dataDir: string, secret: string): void {
  atomicWriteFileSync(join(dataDir, ".secret"), secret.trim(), 0o600);
}
