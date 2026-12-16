import { existsSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";

const LOCK_ACQUIRE_TIMEOUT_MS = 10_000;

function withMigrationLock<T>(
  dbPath: string,
  run: () => T,
  lockTimeoutMs = LOCK_ACQUIRE_TIMEOUT_MS,
): T {
  if (dbPath === ":memory:") return run();
  const lockDb = new DatabaseSync(`${dbPath}.migrate.lock.db`);
  let locked = false;
  try {
    lockDb.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.trunc(lockTimeoutMs))}`);
    lockDb.exec("BEGIN EXCLUSIVE");
    locked = true;
    const result = run();
    lockDb.exec("COMMIT");
    locked = false;
    return result;
  } finally {
    if (locked) {
      try {
        lockDb.exec("ROLLBACK");
      } catch {}
    }
    lockDb.close();
  }
}

export function defaultMigrationsFolder(env = process.env) {
  if (env.PENRIA_MIGRATIONS_DIR) return env.PENRIA_MIGRATIONS_DIR;
  if (env.PENRIA_MIGRATIONS_ROOT) return join(env.PENRIA_MIGRATIONS_ROOT, "sqlite");
  const fromSource = fileURLToPath(new URL("../../../../drizzle/sqlite/", import.meta.url));
  if (existsSync(fromSource)) return fromSource;
  return join(process.cwd(), "drizzle", "sqlite");
}

export function openSqlite(dbPath: string) {
  const sqlite = new DatabaseSync(dbPath);
  try {
    sqlite.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON; PRAGMA cache_size = -20000; PRAGMA temp_store = MEMORY;`);
    const db = drizzle({ client: sqlite });
    return {
      dialect: "sqlite" as const,
      sqlite,
      db,
      migrate(
        migrationsFolder = defaultMigrationsFolder(),
        options: { lockTimeoutMs?: number } = {},
      ) {
        withMigrationLock(dbPath, () => migrate(db, { migrationsFolder }), options.lockTimeoutMs);
      },
      backup: (destPath: string) => backup(sqlite, destPath),
      ping: async () => sqlite.isOpen && sqlite.prepare("SELECT 1 AS ok").get()?.ok === 1,
      close: async () => {
        if (sqlite.isOpen) sqlite.close();
      },
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
export type PenriaDatabase = ReturnType<typeof openSqlite>["db"];
