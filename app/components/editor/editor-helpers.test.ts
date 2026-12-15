import { describe, expect, it } from "vitest";
import {
  flattenCategoryTree,
  generateShortIdSlug,
  isSafeLinkUrl,
  isValidSlug,
} from "./editor-helpers";
import { draftProtection, protectionChanged } from "./post-protection";

describe("post-protection", () => {
  it("resolves draft visibility from draftSnapshot when present", () => {
    expect(
      draftProtection({
        visibility: "public",
        passwordProtected: false,
        draftPasswordProtected: true,
        draftSnapshot: { visibility: "unlisted" },
      }),
    ).toEqual({
      visibility: "unlisted",
      passwordProtected: true,
    });
  });

  it("detects visibility or password protection drift", () => {
    const base = {
      visibility: "public" as const,
      passwordProtected: false,
      draftPasswordProtected: false,
      draftSnapshot: null,
    };
    expect(protectionChanged(base, { ...base })).toBe(false);
    expect(protectionChanged(base, { ...base, visibility: "private" })).toBe(true);
    expect(protectionChanged(base, { ...base, draftPasswordProtected: true })).toBe(true);
    expect(protectionChanged(base, { ...base, draftSnapshot: { visibility: "unlisted" } })).toBe(
      true,
    );
  });
});

describe("editor-helpers", () => {
  it("validates and generates ASCII slugs", () => {
    expect(isValidSlug("hello-world-2026")).toBe(true);
    expect(isValidSlug("Invalid_Slug")).toBe(false);
    expect(isValidSlug("")).toBe(false);
    const generated = generateShortIdSlug(8);
    expect(generated).toHaveLength(8);
    expect(isValidSlug(generated)).toBe(true);
  });

  it("validates safe link URLs", () => {
    expect(isSafeLinkUrl("https://example.com/path")).toBe(true);
    expect(isSafeLinkUrl("mailto:hi@example.com")).toBe(true);
    expect(isSafeLinkUrl("/posts/abc")).toBe(true);
    expect(isSafeLinkUrl("//evil.com")).toBe(false);
    expect(isSafeLinkUrl("javascript:alert(1)")).toBe(false);
  });

  it("flattens 3-level category trees with indentation and path labels", () => {
    const flat = flattenCategoryTree([
      {
        id: "c1",
        name: "Engineering",
        slug: "engineering",
        parentId: null,
        description: "",
        sortOrder: 0,
        postCount: 2,
        directPostCount: 1,
        totalPostCount: 2,
        depth: 0,
        children: [
          {
            id: "c2",
            name: "Frontend",
            slug: "frontend",
            parentId: "c1",
            description: "",
            sortOrder: 0,
            postCount: 1,
            directPostCount: 0,
            totalPostCount: 1,
            depth: 1,
            children: [
              {
                id: "c3",
                name: "Vue",
                slug: "vue",
                parentId: "c2",
                description: "",
                sortOrder: 0,
                postCount: 1,
                directPostCount: 1,
                totalPostCount: 1,
                depth: 2,
                children: [],
              },
            ],
          },
        ],
      },
    ]);
    expect(flat.map((c) => ({ id: c.id, label: c.label, pathLabel: c.pathLabel }))).toEqual([
      { id: "c1", label: "Engineering", pathLabel: "Engineering" },
      { id: "c2", label: "\u3000Frontend", pathLabel: "Engineering / Frontend" },
      { id: "c3", label: "\u3000\u3000Vue", pathLabel: "Engineering / Frontend / Vue" },
    ]);
  });
});
