import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { defaultMigrationsFolder, openSqlite } from "./client";

it("initializes schema idempotently with foreign keys, check constraints, and cascades", async () => {
  const client = openSqlite(":memory:");
  const db = client.sqlite;
  try {
    client.migrate();
    client.migrate();
    expect(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys).toBe(1);
    db.exec(`
      INSERT INTO users(id,name,email,created_at,updated_at) VALUES('u','u','e',1,1);
      INSERT INTO posts(id,slug,title,content_json,author_id,created_at,updated_at) VALUES('p','s','t','{}','u',1,1);
      INSERT INTO post_likes VALUES('p','visitor',1);
      INSERT INTO comments(id,post_id,root_id,reply_to_id,user_id,author_name,content_md,content_html,created_at,updated_at)
      VALUES ('r','p',null,null,'u','r','md','ht',1,1),('b','p','r','r','u','b','md','ht',1,1),('c','p','r','b','u','c','md','ht',1,1);
    `);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM posts WHERE id='p'").get()).toMatchObject({
      visibility: "public",
      password_hash: null,
    });
    expect(
      db
        .prepare("PRAGMA index_list('comments')")
        .all()
        .map((row) => row.name),
    ).toEqual(
      expect.arrayContaining([
        "idx_comments_post_status",
        "idx_comments_page_status",
        "idx_comments_visitor_trust",
      ]),
    );
    expect(() => db.exec("UPDATE posts SET visibility='private',password_hash='hash'")).toThrow(
      /CHECK/i,
    );
    expect(() => db.exec("UPDATE comments SET post_id=NULL")).toThrow(/CHECK/i);
    expect(() => db.exec("UPDATE comments SET page_id='p'")).toThrow(/CHECK/i);

    db.exec("DELETE FROM comments WHERE id='b'");
    expect(
      db.prepare("SELECT reply_to_id FROM comments WHERE id='c'").get()?.reply_to_id,
    ).toBeNull();
    db.exec("DELETE FROM comments WHERE id='r'");
    expect(db.prepare("SELECT * FROM comments").all()).toEqual([]);
    db.exec("DELETE FROM posts");
    expect(db.prepare("SELECT * FROM post_likes").all()).toEqual([]);
  } finally {
    await client.close();
  }
});

it("releases OS-managed migration lock immediately on SIGKILL and serializes concurrent child processes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "penria-sqlite-lock-"));
  const dbPath = join(dir, "penria.db");
  const lockPath = `${dbPath}.migrate.lock.db`;
  const client = openSqlite(dbPath);
  const clientUrl = pathToFileURL(join(import.meta.dirname, "client.ts")).href;
  const migrationsFolder = defaultMigrationsFolder();

  try {
    // 1. Child process acquires the sidecar exclusive lock, blocks parent while alive,
    //    and releases immediately when terminated via SIGKILL.
    const holder = spawn(
      process.execPath,
      [
        "-e",
        `const { DatabaseSync } = require("node:sqlite");
         const lock = new DatabaseSync(process.argv[1]);
         lock.exec("PRAGMA busy_timeout = 10000");
         lock.exec("BEGIN EXCLUSIVE");
         process.stdout.write("LOCKED\\n");
         setInterval(() => {}, 1000);`,
        lockPath,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    try {
      await new Promise<void>((resolve, reject) => {
        let out = "";
        holder.stdout.on("data", (chunk) => {
          out += chunk.toString("utf8");
          if (out.includes("LOCKED")) resolve();
        });
        holder.once("exit", (code, signal) =>
          reject(new Error(`Holder exited early (code=${code}, signal=${signal})`)),
        );
      });

      expect(() => client.migrate(migrationsFolder, { lockTimeoutMs: 60 })).toThrow(
        /database is locked/i,
      );

      const exited = new Promise<void>((resolve) => holder.once("exit", () => resolve()));
      holder.kill("SIGKILL");
      await exited;
    } finally {
      if (holder.exitCode === null && holder.signalCode === null) holder.kill("SIGKILL");
    }

    // Immediately after SIGKILL, OS kernel released the lock and parent migrates cleanly.
    client.migrate(migrationsFolder, { lockTimeoutMs: 500 });
    expect(client.sqlite.prepare("SELECT 1 AS ok").get()?.ok).toBe(1);

    // 2. Two concurrent child processes racing migration on a fresh database serialize cleanly.
    const raceDbPath = join(dir, "race.db");
    const runChildMigration = () =>
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        const child = spawn(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `import { openSqlite } from ${JSON.stringify(clientUrl)};
             const db = openSqlite(process.argv[1]);
             try {
               db.migrate(process.argv[2]);
             } finally {
               await db.close();
             }`,
            raceDbPath,
            migrationsFolder,
          ],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        let stderr = "";
        child.stderr.on("data", (chunk) => {
          stderr += chunk.toString("utf8");
        });
        child.once("exit", (code) => resolve({ code, stderr }));
      });

    const [a, b] = await Promise.all([runChildMigration(), runChildMigration()]);
    expect(a).toEqual({ code: 0, stderr: "" });
    expect(b).toEqual({ code: 0, stderr: "" });

    const verified = openSqlite(raceDbPath);
    try {
      const tables = verified.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'posts'")
        .all();
      expect(tables).toHaveLength(1);
    } finally {
      await verified.close();
    }
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
