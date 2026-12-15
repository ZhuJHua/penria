import { closeSync, existsSync, openSync, rmSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";

const LOCK_WAIT_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function withMigrationLock<T>(dbPath: string, run: () => T): T {
  if (dbPath === ":memory:") return run();
  const lockPath = `${dbPath}.migrate.lock`;
  const deadline = Date.now() + 10_000;
  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = openSync(lockPath, "wx", 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || Date.now() >= deadline) {
        throw error;
      }
      Atomics.wait(LOCK_WAIT_BUFFER, 0, 0, 25);
    }
  }
  try {
    return run();
  } finally {
    closeSync(fd);
    rmSync(lockPath, { force: true });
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
      migrate(migrationsFolder = defaultMigrationsFolder()) {
        withMigrationLock(dbPath, () => migrate(db, { migrationsFolder }));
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
