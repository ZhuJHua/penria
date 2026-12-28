import { expect, it } from "vitest";
import { CLIENT_IP_HEADER } from "../index";
import { credentials, headless, useServiceHarness } from "./test-harness";

const { start } = useServiceHarness("penria-auth-settings-");

it("respects locked settings, tolerant reads, partial comment patches, deep-merged head, and public omission", async () => {
  const longTitle = "很长的锁定站点标题".repeat(10);
  const longDescription = "很长的历史站点简介。".repeat(45);
  const app = await start({
    ...headless,
    PENRIA_AUTH_SECRET: "super-secret-value-that-must-never-export",
    PENRIA_SITE_TITLE: longTitle,
    PENRIA_SITE_DESCRIPTION: longDescription,
    PENRIA_SITE_LOCKED: "true",
  });

  // Legacy oversized locked fields read cleanly; corrupt fields fall back per-field
  expect((await app.settings.get()).title).toBe(longTitle);
  expect((await app.settings.get()).description).toBe(longDescription);
  await app.repositories.settings.setMany({ defaultLocale: "invalid-locale", author: "Editor" });
  app.readCache.clear();
  expect((await app.settings.get()).defaultLocale).toBe("zh-CN");
  expect((await app.settings.get()).author).toBe("Editor");

  // Locked fields remain read-only while operational settings & partial comment patches merge cleanly
  const updated = await app.settings.update({
    title: "尝试覆盖标题",
    caption: "行到水穷处",
    comments: {
      moderation: "all",
      blockedWords: ["secret-word"],
      blockedIpHashes: ["hash-alpha"],
      maxLinks: 1,
    },
  });
  expect(updated.title).toBe(longTitle);
  expect(updated.caption).toBe("行到水穷处");

  const afterPartial = await app.settings.update({
    comments: { requireEmail: true },
    motif: { mode: "manual", motif: "mid-autumn", greeting: "中秋快乐" },
  });
  expect(afterPartial.comments).toEqual({
    moderation: "all",
    requireEmail: true,
    gravatarEnabled: false,
    blockedWords: ["secret-word"],
    blockedIpHashes: ["hash-alpha"],
    maxLinks: 1,
  });
  expect(afterPartial.motif).toEqual({
    mode: "manual",
    motif: "mid-autumn",
    density: "balanced",
    greeting: "中秋快乐",
    expiresAt: "",
  });

  const afterMotifPartial = await app.settings.update({ motif: { density: "subtle" } });
  expect(afterMotifPartial.motif).toEqual({
    mode: "manual",
    motif: "mid-autumn",
    density: "subtle",
    greeting: "中秋快乐",
    expiresAt: "",
  });

  // Concurrent overlapping partial motif patches preserve independent fields atomically.
  await Promise.all([
    app.settings.update({ motif: { mode: "off" } }),
    app.settings.update({ motif: { density: "festive" } }),
  ]);
  expect((await app.settings.getFresh()).motif).toEqual({
    mode: "off",
    motif: "mid-autumn",
    density: "festive",
    greeting: "中秋快乐",
    expiresAt: "",
  });
  await app.settings.update({ motif: { mode: "manual", density: "subtle" } });

  const publicSettings = await app.settings.getPublic();
  expect(publicSettings.caption).toBe("行到水穷处");
  expect(publicSettings.motif).toEqual(afterMotifPartial.motif);
  expect("blockedWords" in publicSettings.comments).toBe(false);

  // Partial head updates deep-merge sibling fields and clear explicit "" / null when unlocked
  const unlocked = await start({ ...headless, PENRIA_SITE_DESCRIPTION: longDescription });
  await unlocked.settings.update({
    head: {
      favicon: "/favicon.ico",
      meta: { description: "Meta desc", keywords: "penria,blog" },
      verification: { google: "g-token", bing: "b-token" },
    },
  });
  const mergedHead = (
    await unlocked.settings.update({
      head: {
        meta: { author: "Penria Author", keywords: "" },
        verification: { bing: null, baidu: "bd-token" },
      },
    })
  ).head;
  expect(mergedHead).toEqual({
    favicon: "/favicon.ico",
    meta: { description: "Meta desc", author: "Penria Author" },
    verification: { google: "g-token", baidu: "bd-token" },
  });
});

it("rotates session cookies on password change and rate-limits repeated attempts", async () => {
  const baseUrl = "https://blog.example.com";
  const app = await start({ ...headless, PENRIA_BASE_URL: baseUrl });
  const admin = (await app.repositories.admins.findPrimaryAdmin())!;

  const cookieHeader = (headers: Headers) =>
    headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");

  const sessionA = await app.auth.api.signInEmail({ body: credentials, returnHeaders: true });
  const sessionB = await app.auth.api.signInEmail({ body: credentials, returnHeaders: true });
  const cookieA = cookieHeader(sessionA.headers);
  const headersA = new Headers({ cookie: cookieA });
  const headersB = new Headers({ cookie: cookieHeader(sessionB.headers) });

  // Rate limit on rapid wrong password attempts
  const statuses: number[] = [];
  let retryAfter: string | null = null;
  for (let i = 0; i < 4; i++) {
    const res = await app.auth.handler(
      new Request(`${baseUrl}/api/auth/change-password`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: cookieA,
          origin: baseUrl,
          [CLIENT_IP_HEADER]: "198.51.100.200",
        },
        body: JSON.stringify({
          currentPassword: "wrong-password-123",
          newPassword: "another-password-456",
          revokeOtherSessions: false,
        }),
      }),
    );
    statuses.push(res.status);
    if (res.status === 429) {
      retryAfter = res.headers.get("retry-after") ?? res.headers.get("x-retry-after");
    }
  }
  expect(statuses).toEqual([400, 400, 400, 429]);
  expect(Number(retryAfter)).toBeGreaterThan(0);

  // Valid password rotation forwards replacement Set-Cookie and revokes other sessions
  const rotated = await app.auth.api.changePassword({
    headers: headersA,
    returnHeaders: true,
    body: {
      currentPassword: credentials.password,
      newPassword: "a brand new stronger passphrase",
      revokeOtherSessions: true,
    },
  });
  expect(rotated.headers.getSetCookie().length).toBeGreaterThan(0);
  expect(
    (
      await app.auth.api.getSession({
        headers: new Headers({ cookie: cookieHeader(rotated.headers) }),
      })
    )?.user.id,
  ).toBe(admin.id);
  expect(await app.auth.api.getSession({ headers: headersB })).toBeNull();
});
