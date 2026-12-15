import { expect, it } from "vitest";
import { openSqlite } from "./client";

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
