import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { inspectSqliteDatabase } from "../../setup/probe";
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
    db.exec(`
      INSERT INTO post_revisions(id,post_id,reason,label,title,excerpt,content_json,cover_media_id,category_id,tag_ids,created_at)
      VALUES ('rev1','p','publish',null,'t','','{}','missing-media','missing-cat','[]',1);
    `);
    expect(() =>
      db.exec(
        "INSERT INTO post_revisions(id,post_id,reason,title,content_json,created_at) VALUES ('rev-bad','p','bogus','t','{}',1)",
      ),
    ).toThrow(/CHECK/i);
    expect(
      db
        .prepare("PRAGMA index_list('post_revisions')")
        .all()
        .map((row) => row.name),
    ).toEqual(expect.arrayContaining(["idx_post_revisions_timeline", "idx_post_revisions_auto"]));
    db.exec("DELETE FROM posts");
    expect(db.prepare("SELECT * FROM post_likes").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM post_revisions").all()).toEqual([]);
  } finally {
    await client.close();
  }
});

it("upgrades v1 database to v2 and backfills initial publish revisions for published posts only", async () => {
  const dir = mkdtempSync(join(tmpdir(), "penria-sqlite-upgrade-"));
  const dbPath = join(dir, "penria.db");
  const v1Dir = join(dir, "v1-migrations");
  const allMigrationsDir = defaultMigrationsFolder();
  const initFolder = readdirSync(allMigrationsDir)
    .sort()
    .find((name) => name.endsWith("_init"))!;

  mkdirSync(v1Dir, { recursive: true });
  cpSync(join(allMigrationsDir, initFolder), join(v1Dir, initFolder), { recursive: true });

  const client = openSqlite(dbPath);
  try {
    client.migrate(v1Dir);
    const db = client.sqlite;
    db.exec(`
      INSERT INTO users(id,name,email,role,created_at,updated_at) VALUES ('u1','Admin','a@example.com','admin',1,1);
      INSERT INTO categories(id,slug,name,created_at) VALUES ('c1','tech','Tech',1);
      INSERT INTO tags(id,slug,name,created_at) VALUES ('t3','z','Z',1),('t1','a','A',1),('t2','m','M',1);
      INSERT INTO media(id,sha256,status,visibility,storage_driver,storage_key,original_name,mime_type,size_bytes,created_at)
        VALUES ('m1','sha1','ready','public','local','k1','cover.png','image/png',100,1);
      INSERT INTO posts(id,slug,title,excerpt,cover_media_id,category_id,content_json,status,author_id,published_at,created_at,updated_at)
        VALUES
          ('p-pub','pub','Published','Ex','m1','c1','{"type":"doc","attrs":{"v":3},"content":[{"type":"paragraph"}]}','published','u1',1700000000000,1699999000000,1700000050000),
          ('p-pub-nodate','pub-nd','No Date','',NULL,NULL,'{"type":"doc","attrs":{"v":3},"content":[{"type":"paragraph"}]}','published','u1',NULL,1699999000000,1700000060000),
          ('p-pub-scheduled','pub-sched','Scheduled','',NULL,NULL,'{"type":"doc","attrs":{"v":3},"content":[{"type":"paragraph"}]}','published','u1',1900000000000,1699999000000,1700000065000),
          ('p-draft','dr','Draft','',NULL,NULL,'{"type":"doc","attrs":{"v":3},"content":[{"type":"paragraph"}]}','draft','u1',NULL,1699999000000,1700000070000),
          ('p-del','del','Deleted','',NULL,NULL,'{"type":"doc","attrs":{"v":3},"content":[{"type":"paragraph"}]}','deleted','u1',1700000000000,1699999000000,1700000080000);
      INSERT INTO post_tags(post_id,tag_id) VALUES ('p-pub','t3'),('p-pub','t1'),('p-pub','t2');
    `);

    // Probe detects v1 DB as compatible Penria DB with 1 pending migration
    expect(inspectSqliteDatabase(dbPath, allMigrationsDir)).toMatchObject({
      ok: true,
      status: "existing_penria_admin",
      existingSite: { pendingMigrations: 1, adminCount: 1, postCount: 4 },
    });

    // Upgrade to v2 and verify idempotency + probe
    client.migrate(allMigrationsDir);
    client.migrate(allMigrationsDir);
    expect(inspectSqliteDatabase(dbPath, allMigrationsDir)).toMatchObject({
      ok: true,
      status: "existing_penria_admin",
      existingSite: { pendingMigrations: 0, adminCount: 1, postCount: 4 },
    });

    const revisions = db
      .prepare(
        "SELECT id, post_id, reason, label, title, excerpt, cover_media_id, category_id, tag_ids, created_at FROM post_revisions ORDER BY id ASC",
      )
      .all();
    expect(revisions).toEqual([
      {
        id: "p-pub",
        post_id: "p-pub",
        reason: "publish",
        label: null,
        title: "Published",
        excerpt: "Ex",
        cover_media_id: "m1",
        category_id: "c1",
        tag_ids: '["t1","t2","t3"]',
        created_at: 1700000000000,
      },
      {
        id: "p-pub-nodate",
        post_id: "p-pub-nodate",
        reason: "publish",
        label: null,
        title: "No Date",
        excerpt: "",
        cover_media_id: null,
        category_id: null,
        tag_ids: "[]",
        created_at: 1700000060000,
      },
      {
        id: "p-pub-scheduled",
        post_id: "p-pub-scheduled",
        reason: "publish",
        label: null,
        title: "Scheduled",
        excerpt: "",
        cover_media_id: null,
        category_id: null,
        tag_ids: "[]",
        created_at: 1700000065000,
      },
    ]);
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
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
