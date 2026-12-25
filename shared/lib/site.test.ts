import { describe, expect, it } from "vitest";
import { isSafeAdminRedirect, normalizePagePath, resolveDocumentZone } from "./site";

describe("document zone helpers", () => {
  it("normalizes page paths consistently across case, trailing slashes, and html suffixes", () => {
    expect(normalizePagePath("")).toBe("/");
    expect(normalizePagePath("/")).toBe("/");
    expect(normalizePagePath("/ADMIN/Login/")).toBe("/admin/login");
    expect(normalizePagePath("/admin/index.html")).toBe("/admin");
    expect(normalizePagePath("/Setup.html")).toBe("/setup");
  });

  it("classifies public, admin workspace, auth login, setup, api, and external targets", () => {
    expect(resolveDocumentZone("/")).toBe("public");
    expect(resolveDocumentZone("/posts/hello?preview=draft#top")).toBe("public");
    expect(resolveDocumentZone("/rss.xml")).toBe("public");

    expect(resolveDocumentZone("/admin")).toBe("admin");
    expect(resolveDocumentZone("/ADMIN/pages/new")).toBe("admin");
    expect(resolveDocumentZone("/admin/posts/123?preview=draft")).toBe("admin");

    expect(resolveDocumentZone("/admin/login")).toBe("auth");
    expect(resolveDocumentZone("/ADMIN/LOGIN/?redirect=%2Fadmin")).toBe("auth");

    expect(resolveDocumentZone("/setup")).toBe("setup");
    expect(resolveDocumentZone("/Setup/")).toBe("setup");

    expect(resolveDocumentZone("/api/public/site")).toBe("api");
    expect(resolveDocumentZone("/API/admin/posts")).toBe("api");

    expect(resolveDocumentZone("https://example.com/admin")).toBe("external");
    expect(resolveDocumentZone("//example.com/admin")).toBe("external");
    expect(resolveDocumentZone("mailto:test@example.com")).toBe("external");
    expect(resolveDocumentZone("")).toBe("external");
  });

  it("validates safe admin redirect paths while rejecting login loops and external origins", () => {
    expect(isSafeAdminRedirect("/admin")).toBe("/admin");
    expect(isSafeAdminRedirect("/admin/posts?status=draft#top")).toBe(
      "/admin/posts?status=draft#top",
    );
    expect(isSafeAdminRedirect("/admin/login")).toBeNull();
    expect(isSafeAdminRedirect("/admin/login/")).toBeNull();
    expect(isSafeAdminRedirect("/posts/hello")).toBeNull();
    expect(isSafeAdminRedirect("//evil.example/admin")).toBeNull();
  });
});
