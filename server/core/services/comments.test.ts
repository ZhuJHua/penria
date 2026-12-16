import { expect, it } from "vitest";
import { CommentError } from "../index";
import { headless, makeDoc, useServiceHarness } from "./test-harness";

const { start } = useServiceHarness("penria-comments-");

it("enforces comment anti-spam, sliding-window rate limits, moderation, trust, author reply, and idempotency", async () => {
  let turnstileValid = false;
  let onTurnstile: (() => Promise<void> | void) | undefined;
  const app = await start(headless, {
    commentMinSubmitMs: 1000,
    verifyTurnstile: async (token) => {
      await onTurnstile?.();
      return token === "good-turnstile" && turnstileValid;
    },
  });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;
  const post = await app.posts.create(admin.id, {
    title: "来信测试文章",
    slug: "letters-post",
    contentJson: makeDoc(["欢迎来信"]),
    status: "published",
    excerpt: "",
    allowComments: true,
    pinned: false,
  });

  const now = Date.now();
  const validToken = app.comments.issueFormToken(post.id, now - 5000);
  const fastToken = app.comments.issueFormToken(post.id, now - 100);
  const visitorA = "aB_-".repeat(8);
  const visitorB = "visitor-b-token-12345678901234";

  // Honeypot, min submit time, tampered token, Turnstile failure
  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Bot",
        contentMd: "Hi",
        websiteTrap: "http://spam.test",
        renderToken: validToken,
      },
    }),
  ).rejects.toMatchObject({ code: "spam_detected", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: { authorName: "Fast", contentMd: "Hi", renderToken: fastToken },
    }),
  ).rejects.toMatchObject({ code: "submitted_too_fast", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.10",
      visitorToken: visitorA,
      nowMs: now,
      input: { authorName: "Tamper", contentMd: "Hi", renderToken: "12345.bad" },
    }),
  ).rejects.toMatchObject({ code: "invalid_form_token", status: 400 });

  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.11",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Alice",
        contentMd: "First comment",
        renderToken: validToken,
        turnstileToken: "bad-token",
      },
    }),
  ).rejects.toMatchObject({ code: "turnstile_failed", status: 400 });

  // First-time moderation, split public/mine visibility, and masked admin inbox
  turnstileValid = true;
  const first = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.20",
    visitorToken: visitorA,
    nowMs: now,
    input: {
      authorName: "沈鹤",
      authorEmail: "shenhe@example.com",
      authorUrl: "https://shenhe.example.com",
      contentMd: "第一封来信 **加粗** <script>bad()</script>",
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(first.pending).toBe(true);
  expect(first.comment.contentHtml).toContain("<strong>加粗</strong>");
  expect(first.comment.contentHtml).not.toContain("<script>");
  expect("authorEmail" in first.comment).toBe(false);
  expect("ipHash" in first.comment).toBe(false);
  expect(await app.comments.listPublic(post.id)).toHaveLength(0);
  expect((await app.comments.listMinePending(post.id, visitorA)).map((c) => c.id)).toEqual([
    first.comment.id,
  ]);
  expect(await app.comments.listMinePending(post.id, visitorB)).toHaveLength(0);

  const inbox = await app.comments.listAdmin({ status: "pending" });
  expect(inbox.counts).toEqual({ pending: 1, approved: 0, spam: 0 });
  expect(inbox.comments[0]).toMatchObject({
    emailMask: "s***@e***.com",
    websiteMask: "s***.example.com",
  });

  // Moderation & author reply auto-approving parent + flattening nested replies
  await expect(
    app.comments.replyAsAuthor("missing", admin, { contentMd: "Hi" }),
  ).rejects.toMatchObject({ status: 404 });
  await app.comments.moderate(first.comment.id, { action: "spam" });
  await expect(
    app.comments.replyAsAuthor(first.comment.id, admin, { contentMd: "Hi" }),
  ).rejects.toMatchObject({ status: 409 });
  await app.comments.moderate(first.comment.id, { action: "restore" });

  const { reply, parentApproved } = await app.comments.replyAsAuthor(first.comment.id, admin, {
    contentMd: "谢谢来信！",
  });
  expect(parentApproved).toBe(true);
  expect(reply).toMatchObject({ isAuthor: true, rootId: first.comment.id });
  expect(await app.comments.listPublic(post.id)).toHaveLength(2);

  // Trusted visitor auto-approved; spoofing email from a different visitor is still held
  const second = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.21",
    visitorToken: visitorA,
    nowMs: now,
    input: {
      authorName: "沈鹤",
      contentMd: "第二次留言应该直接公开",
      replyToId: reply.id,
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(second.pending).toBe(false);
  expect(second.comment).toMatchObject({ rootId: first.comment.id, replyToId: reply.id });

  const spoof = await app.comments.submit({
    postId: post.id,
    clientIp: "203.0.113.22",
    visitorToken: visitorB,
    nowMs: now,
    input: {
      authorName: "冒充者",
      authorEmail: "shenhe@example.com",
      contentMd: "冒充邮箱测试",
      renderToken: validToken,
      turnstileToken: "good-turnstile",
    },
  });
  expect(spoof.pending).toBe(true);

  // Blocked words & maxLinks (counting authorUrl) downgrade to pending even when moderation = "none"
  await app.settings.update({
    comments: { moderation: "none", blockedWords: ["推广"], maxLinks: 1 },
  });
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.23",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "访客",
          contentMd: "欢迎联系广告推广合作",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.24",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "访客",
          authorUrl: "https://my-site.example",
          contentMd: "看 [this](https://a.test)",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);

  // Sliding-window rate limit (no fixed-window boundary burst)
  const t0 = now + 10_000;
  const slidingIp = "203.0.113.99";
  const submitAt = (atMs: number, i: number) =>
    app.comments.submit({
      postId: post.id,
      clientIp: slidingIp,
      visitorToken: visitorA,
      nowMs: atMs,
      input: {
        authorName: "Slider",
        contentMd: `Msg ${i}`,
        renderToken: app.comments.issueFormToken(post.id, atMs - 5000),
        turnstileToken: "good-turnstile",
      },
    });
  await submitAt(t0, 1);
  for (let i = 2; i <= 5; i++) await submitAt(t0 + 599_000, i);
  await submitAt(t0 + 601_000, 6);
  await expect(submitAt(t0 + 601_000, 7)).rejects.toSatisfy(
    (err: unknown) => err instanceof CommentError && err.status === 429 && err.retryAfter === 598,
  );

  // Atomic comment idempotency replays retry, rejects edited payload, and stays reserved after delete
  const idemToken = app.comments.issueFormToken(post.id, t0 - 5000);
  const idemBase = {
    postId: post.id,
    clientIp: "203.0.113.77",
    visitorToken: "visitor-idem-token-12345678901",
    nowMs: t0,
    input: {
      authorName: "Retry Reader",
      contentMd: "Only once please!",
      renderToken: idemToken,
      turnstileToken: "good-turnstile",
      clientSubmissionId: "sub-001122334455",
    },
  };
  const firstIdem = await app.comments.submit(idemBase);
  const retryIdem = await app.comments.submit({ ...idemBase, nowMs: t0 + 1000 });
  expect(retryIdem.comment.id).toBe(firstIdem.comment.id);
  await expect(
    app.comments.submit({
      ...idemBase,
      nowMs: t0 + 2000,
      input: { ...idemBase.input, contentMd: "Edited text!" },
    }),
  ).rejects.toMatchObject({ code: "comment_idempotency_mismatch", status: 409 });
  await app.comments.moderate(firstIdem.comment.id, { action: "delete" });
  await expect(app.comments.submit({ ...idemBase, nowMs: t0 + 3000 })).rejects.toMatchObject({
    code: "comment_already_processed",
    status: 409,
  });

  // Policy and post visibility are re-checked inside the transaction after Turnstile resolves
  onTurnstile = async () => {
    await app.settings.update({ comments: { moderation: "all" } });
  };
  expect(
    (
      await app.comments.submit({
        postId: post.id,
        clientIp: "203.0.113.88",
        visitorToken: visitorA,
        nowMs: now,
        input: {
          authorName: "Reader",
          contentMd: "Mid-flight policy change",
          renderToken: validToken,
          turnstileToken: "good-turnstile",
        },
      })
    ).pending,
  ).toBe(true);

  onTurnstile = async () => {
    await app.posts.withdraw(post.id);
  };
  await expect(
    app.comments.submit({
      postId: post.id,
      clientIp: "203.0.113.89",
      visitorToken: visitorA,
      nowMs: now,
      input: {
        authorName: "Reader",
        contentMd: "Withdrawn mid-flight",
        renderToken: validToken,
        turnstileToken: "good-turnstile",
      },
    }),
  ).rejects.toMatchObject({ code: "post_not_found", status: 404 });
});
