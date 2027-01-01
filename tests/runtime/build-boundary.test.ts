import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parse as parseSfc } from "vue/compiler-sfc";
import { type DocumentZone, resolveDocumentZone } from "#shared/lib/site";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".vue"]);
const VUE_SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function toPosix(path: string): string {
  return path.split("\\").join("/");
}

function extractScriptSources(filePath: string): { text: string; kind: ts.ScriptKind }[] {
  const raw = readFileSync(filePath, "utf8");
  const ext = extname(filePath);
  if (ext !== ".vue") {
    const kind = ext === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    return [{ text: raw, kind }];
  }
  const blocks: { text: string; kind: ts.ScriptKind }[] = [];
  for (const match of raw.matchAll(VUE_SCRIPT_RE)) {
    const text = match[1];
    if (text?.trim()) {
      blocks.push({ text, kind: ts.ScriptKind.TS });
    }
  }
  return blocks;
}

function collectImports(filePath: string): string[] {
  const specifiers: string[] = [];
  for (const { text, kind } of extractScriptSources(filePath)) {
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
    const visit = (node: ts.Node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        specifiers.push(node.moduleSpecifier.text);
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference) &&
        ts.isStringLiteral(node.moduleReference.expression)
      ) {
        specifiers.push(node.moduleReference.expression.text);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        specifiers.push(node.argument.literal.text);
      } else if (ts.isCallExpression(node)) {
        const arg = node.arguments[0];
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
        if ((isDynamicImport || isRequire) && arg && ts.isStringLiteral(arg)) {
          specifiers.push(arg.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return specifiers;
}

function collectDomGlobalRefs(filePath: string): string[] {
  const hits: string[] = [];
  for (const { text, kind } of extractScriptSources(filePath)) {
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
    const visit = (node: ts.Node) => {
      if (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === "document" || node.expression.text === "window")
      ) {
        hits.push(`${node.expression.text}.`);
      } else if (ts.isIdentifier(node) && node.text === "HTMLElement") {
        hits.push("HTMLElement");
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return hits;
}

function hasUseStateCall(filePath: string): boolean {
  for (const { text, kind } of extractScriptSources(filePath)) {
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
    let found = false;
    const visit = (node: ts.Node) => {
      if (found) return;
      if (
        ts.isCallExpression(node) &&
        ((ts.isIdentifier(node.expression) && node.expression.text === "useState") ||
          (ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === "useState"))
      ) {
        found = true;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    if (found) return true;
  }
  return false;
}

function resolvesInside(filePath: string, specifier: string, targetDir: string): boolean {
  if (!specifier.startsWith(".")) return false;
  const target = toPosix(relative(ROOT, resolve(dirname(filePath), specifier)));
  return target === targetDir || target.startsWith(`${targetDir}/`);
}

function matchesPackage(specifier: string, pkg: string): boolean {
  return specifier === pkg || specifier.startsWith(`${pkg}/`);
}

function isServerImport(filePath: string, specifier: string): boolean {
  return (
    resolvesInside(filePath, specifier, "server") ||
    /^(?:~~|@@)\/server(?:\/|$)/.test(specifier) ||
    /^#server(?:\/|$)/.test(specifier) ||
    matchesPackage(specifier, "server")
  );
}

function isAppImport(filePath: string, specifier: string): boolean {
  return (
    resolvesInside(filePath, specifier, "app") ||
    /^(?:~|@)\//.test(specifier) ||
    /^(?:~~|@@)\/app(?:\/|$)/.test(specifier) ||
    matchesPackage(specifier, "app")
  );
}

function isEditorLibImport(filePath: string, specifier: string): boolean {
  return (
    resolvesInside(filePath, specifier, "app/lib/editor") ||
    /^(?:~|@)\/lib\/editor(?:\/|$)/.test(specifier) ||
    /^(?:~~|@@)\/app\/lib\/editor(?:\/|$)/.test(specifier)
  );
}

const FORBIDDEN_SHARED_PACKAGES = [
  "vue",
  "@vue",
  "pinia",
  "@pinia",
  "nuxt",
  "#app",
  "#imports",
  "nitro",
  "nitropack",
  "drizzle-orm",
  "pg",
  "node:sqlite",
  "sqlite",
  "@tiptap/vue-3",
  "better-auth",
  "@better-auth",
  "sharp",
  "shiki",
  "@shikijs",
  "sanitize-html",
] as const;

function isForbiddenSharedImport(filePath: string, specifier: string): boolean {
  return (
    isServerImport(filePath, specifier) ||
    isAppImport(filePath, specifier) ||
    FORBIDDEN_SHARED_PACKAGES.some((pkg) => matchesPackage(specifier, pkg))
  );
}

function isForbiddenPublicImport(filePath: string, specifier: string): boolean {
  return (
    matchesPackage(specifier, "@tiptap") ||
    matchesPackage(specifier, "shiki") ||
    matchesPackage(specifier, "@shikijs") ||
    isEditorLibImport(filePath, specifier)
  );
}

function extractStaticPathFromExpression(exprSource: string): string | null {
  const sf = ts.createSourceFile("expr.ts", `(${exprSource})`, ts.ScriptTarget.Latest, true);
  const stmt = sf.statements[0];
  if (!stmt || !ts.isExpressionStatement(stmt)) return null;
  let expr: ts.Expression = stmt.expression;
  while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  if (ts.isTemplateExpression(expr)) return expr.head.text;
  return null;
}

function findUnsafeCrossZoneLinks(sfcSource: string, sourceZone: DocumentZone): string[] {
  const ast = parseSfc(sfcSource).descriptor.template?.ast;
  if (!ast) return [];
  const violations: string[] = [];

  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const el = node as {
      type?: number;
      tag?: string;
      props?: Array<{
        type?: number;
        name?: string;
        value?: { content?: string };
        arg?: { type?: number; content?: string };
        exp?: { type?: number; content?: string };
      }>;
      children?: unknown[];
    };
    if (el.type === 1 && (el.tag === "NuxtLink" || el.tag === "nuxt-link") && el.props) {
      let target: string | null = null;
      let isExternal = false;
      for (const prop of el.props) {
        if (prop.type === 6) {
          if (prop.name === "to" && prop.value?.content !== undefined) {
            target = prop.value.content;
          } else if (prop.name === "external") {
            const val = prop.value?.content;
            isExternal = val === undefined || val === "" || val === "true";
          }
        } else if (prop.type === 7 && prop.name === "bind" && prop.arg?.type === 4) {
          if (prop.arg.content === "to" && prop.exp?.type === 4 && prop.exp.content) {
            target = extractStaticPathFromExpression(prop.exp.content);
          } else if (prop.arg.content === "external" && prop.exp?.type === 4 && prop.exp.content) {
            isExternal = prop.exp.content.trim() === "true";
          }
        }
      }
      if (target) {
        const targetZone = resolveDocumentZone(target);
        if (targetZone !== sourceZone && targetZone !== "external" && !isExternal) {
          violations.push(`<${el.tag} to="${target}">`);
        }
      }
    }
    if (Array.isArray(el.children)) {
      for (const child of el.children) visit(child);
    }
  };
  visit(ast);
  return violations;
}

describe("static architecture boundaries", () => {
  it("enforces shared/ import policy helper rules", () => {
    const sharedFile = join(ROOT, "shared/editor/schema/index.ts");

    for (const forbidden of [
      "pinia",
      "@pinia/nuxt",
      "pg",
      "pg/lib/client",
      "node:sqlite",
      "sqlite",
      "@tiptap/vue-3",
      "@tiptap/vue-3/menus",
      "better-auth",
      "sharp",
      "shiki",
      "@shikijs/core",
      "sanitize-html",
    ]) {
      expect(isForbiddenSharedImport(sharedFile, forbidden)).toBe(true);
    }

    for (const allowed of [
      "@tiptap/core",
      "@tiptap/starter-kit",
      "zod",
      "./local",
      "#shared/lib/theme",
    ]) {
      expect(isForbiddenSharedImport(sharedFile, allowed)).toBe(false);
    }
  });

  it("keeps shared/ free of server, app, framework, DB imports, and DOM globals", () => {
    const sharedFiles = walkSourceFiles(join(ROOT, "shared"));
    expect(sharedFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of sharedFiles) {
      const rel = toPosix(relative(ROOT, file));
      for (const spec of collectImports(file)) {
        if (isForbiddenSharedImport(file, spec)) {
          violations.push(`${rel}: forbidden import "${spec}"`);
        }
      }
      for (const ref of collectDomGlobalRefs(file)) {
        violations.push(`${rel}: forbidden browser DOM global "${ref}"`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("prevents app/ from importing server/", () => {
    const appFiles = walkSourceFiles(join(ROOT, "app"));
    expect(appFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of appFiles) {
      const rel = toPosix(relative(ROOT, file));
      for (const spec of collectImports(file)) {
        if (isServerImport(file, spec)) {
          violations.push(`${rel}: forbidden server import "${spec}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps public pages, layouts, shared app helpers, UI/public components, and error page free of @tiptap, shiki, and ~/lib/editor", () => {
    const publicPages = walkSourceFiles(join(ROOT, "app/pages")).filter((file) => {
      const rel = toPosix(relative(ROOT, file));
      return !rel.startsWith("app/pages/admin/") && rel !== "app/pages/setup.vue";
    });
    const middlewareDir = join(ROOT, "app/middleware");
    const publicFiles = [
      ...publicPages,
      join(ROOT, "app/app.vue"),
      join(ROOT, "app/layouts/public.vue"),
      ...(existsSync(middlewareDir) ? walkSourceFiles(middlewareDir) : []),
      ...walkSourceFiles(join(ROOT, "app/components/public")),
      ...walkSourceFiles(join(ROOT, "app/components/app")),
      ...walkSourceFiles(join(ROOT, "app/composables")),
      ...walkSourceFiles(join(ROOT, "app/stores")),
      ...walkSourceFiles(join(ROOT, "app/utils")),
      join(ROOT, "app/error.vue"),
    ];
    expect(publicFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of publicFiles) {
      const rel = toPosix(relative(ROOT, file));
      for (const spec of collectImports(file)) {
        if (isForbiddenPublicImport(file, spec)) {
          violations.push(`${rel}: forbidden public import "${spec}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("forbids Nuxt useState calls anywhere in app/", () => {
    const appFiles = walkSourceFiles(join(ROOT, "app"));
    expect(appFiles.length).toBeGreaterThan(0);

    const violations = appFiles
      .filter((file) => hasUseStateCall(file))
      .map((file) => toPosix(relative(ROOT, file)));

    expect(violations).toEqual([]);
  });

  it("requires public and setup Vue templates linking across document zones to use external navigation", () => {
    expect(
      findUnsafeCrossZoneLinks('<template><NuxtLink to="/admin" /></template>', "public"),
    ).toEqual(['<NuxtLink to="/admin">']);
    expect(
      findUnsafeCrossZoneLinks(
        '<template><NuxtLink to="/admin" :external="false" /></template>',
        "public",
      ),
    ).toEqual(['<NuxtLink to="/admin">']);
    expect(
      findUnsafeCrossZoneLinks(
        '<template><NuxtLink to="/admin" external="false" /></template>',
        "public",
      ),
    ).toEqual(['<NuxtLink to="/admin">']);
    expect(
      findUnsafeCrossZoneLinks(`<template><NuxtLink :to="'/admin'" /></template>`, "public"),
    ).toEqual(['<NuxtLink to="/admin">']);
    expect(
      findUnsafeCrossZoneLinks(
        `<template><NuxtLink :to="\`/admin/posts/\${id}\`" /></template>`,
        "public",
      ),
    ).toEqual(['<NuxtLink to="/admin/posts/">']);
    expect(
      findUnsafeCrossZoneLinks('<template><NuxtLink to="/posts/admin" /></template>', "public"),
    ).toEqual([]);
    expect(
      findUnsafeCrossZoneLinks('<template><NuxtLink to="/admin" external /></template>', "public"),
    ).toEqual([]);
    expect(
      findUnsafeCrossZoneLinks(
        '<template><NuxtLink to="/admin" :external="true" /></template>',
        "public",
      ),
    ).toEqual([]);

    const publicPages = walkSourceFiles(join(ROOT, "app/pages")).filter((file) => {
      const rel = toPosix(relative(ROOT, file));
      return !rel.startsWith("app/pages/admin/");
    });
    const publicTemplates = [
      ...publicPages,
      join(ROOT, "app/layouts/public.vue"),
      ...walkSourceFiles(join(ROOT, "app/components/public")),
      join(ROOT, "app/error.vue"),
    ].filter((file) => file.endsWith(".vue"));

    const violations: string[] = [];
    for (const file of publicTemplates) {
      const rel = toPosix(relative(ROOT, file));
      const zone: DocumentZone = rel === "app/pages/setup.vue" ? "setup" : "public";
      for (const hit of findUnsafeCrossZoneLinks(readFileSync(file, "utf8"), zone)) {
        violations.push(`${rel}: cross-zone ${hit} missing external`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("follows both from and side-effect static chunk imports while ignoring dynamic imports", () => {
    const sample =
      'import{a}from"./a.js";export*from"./b.js";import"./c.js";import "./d.js";const lazy=()=>import("./lazy.js");';
    const matches = Array.from(sample.matchAll(STATIC_CHUNK_IMPORT_RE), (m) => m[1]);
    expect(matches).toEqual(["a.js", "b.js", "c.js", "d.js"]);
  });

  it("enforces semantic --z-* elevation tokens in Vue components instead of ad-hoc numeric z-index utilities", () => {
    const tokensCss = readFileSync(join(ROOT, "packages/ui/src/styles/tokens.css"), "utf8");
    const tokenValues = new Map<string, number>();
    for (const match of tokensCss.matchAll(/(--z-[a-z-]+)\s*:\s*(-?\d+)\s*;/g)) {
      tokenValues.set(match[1]!, Number(match[2]));
    }

    const orderedLayers = [
      "--z-ambient",
      "--z-sticky",
      "--z-header",
      "--z-dialog",
      "--z-popover",
      "--z-toast",
      "--z-skip",
    ] as const;
    for (const name of orderedLayers) {
      expect(tokenValues.has(name), `missing ${name} in packages/ui/src/styles/tokens.css`).toBe(
        true,
      );
    }
    for (let i = 1; i < orderedLayers.length; i += 1) {
      const prev = orderedLayers[i - 1]!;
      const curr = orderedLayers[i]!;
      expect(tokenValues.get(prev)!).toBeLessThan(tokenValues.get(curr)!);
    }

    const vueFiles = [join(ROOT, "app"), join(ROOT, "packages/ui/src")]
      .flatMap(walkSourceFiles)
      .filter((file) => file.endsWith(".vue"));
    const rawNumericZRe =
      /(?:^|[\s"'`])(?:[a-z0-9-[\]]+:)*-?z-(?:\d+|\[\s*-?\d+\s*\])(?=$|[\s"'`])/g;
    const tokenZRe = /z-\((--[a-z0-9-]+)\)/g;
    const violations: string[] = [];

    for (const file of vueFiles) {
      const rel = toPosix(relative(ROOT, file));
      const descriptor = parseSfc(readFileSync(file, "utf8")).descriptor;
      const blocks = [
        descriptor.template?.content ?? "",
        descriptor.script?.content ?? "",
        descriptor.scriptSetup?.content ?? "",
      ];
      for (const content of blocks) {
        for (const match of content.matchAll(rawNumericZRe)) {
          violations.push(`${rel}: raw numeric z-index class "${match[0].trim()}"`);
        }
        for (const match of content.matchAll(tokenZRe)) {
          const token = match[1]!;
          if (!tokenValues.has(token)) {
            violations.push(`${rel}: undefined elevation token "${token}"`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

interface ManifestResource {
  resourceType?: string;
  file?: string;
  isEntry?: boolean;
}

interface PrecomputedManifest {
  dependencies: Record<
    string,
    {
      scripts?: Record<string, ManifestResource>;
      preload?: Record<string, ManifestResource>;
    }
  >;
}

const NUXT_CLIENT_DIR = join(ROOT, ".output/public/_nuxt");
const NUXT_SERVER_DIR = join(ROOT, ".output/server");
const HAS_BUILT_CLIENT = existsSync(NUXT_CLIENT_DIR);
const CLIENT_MANIFEST_PATH = join(ROOT, ".output/server/_chunks/precomputed.mjs");
const STATIC_CHUNK_IMPORT_RE = /(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g;
const DESIGN_GALLERY_LEAK_RE = /DesignGalleryPage|\/__design\b/;
const FORBIDDEN_PUBLIC_BUNDLE_MARKERS: readonly { name: string; pattern: RegExp }[] = [
  { name: "@tiptap / tiptap", pattern: /tiptap/i },
  { name: "ProseMirror", pattern: /prosemirror/i },
  { name: "shiki", pattern: /@shikijs|\bshiki\b/i },
  { name: "zod", pattern: /\bZodError\b|_zod\b/ },
  { name: "admin messages", pattern: /\beditorTabsAdd\b/ },
  {
    name: "@internationalized/date / CalendarDate",
    pattern:
      /@internationalized\/date|\bCalendarDate\b|Invalid ISO 8601|\bDateFieldRoot\b|\bCalendarRoot\b/,
  },
  { name: "Reka Select", pattern: /\bSelectViewport\b|\bSelectRoot\b/ },
  { name: "Reka NumberField", pattern: /\bNumberFieldRoot\b|\bNumberFieldInput\b/ },
];

function walkBuiltFiles(dir: string, extensions: ReadonlySet<string>): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      results.push(...walkBuiltFiles(full, extensions));
    } else if (entry.isFile() && extensions.has(extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function collectTransitiveStaticChunks(initialFiles: Set<string>, clientDir: string): Set<string> {
  const visited = new Set<string>();
  const queue = [...initialFiles];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (visited.has(file)) continue;
    const fullPath = join(clientDir, file);
    if (!existsSync(fullPath)) continue;
    visited.add(file);
    const code = readFileSync(fullPath, "utf8");
    for (const match of code.matchAll(STATIC_CHUNK_IMPORT_RE)) {
      const imported = match[1];
      if (imported && !visited.has(imported)) {
        queue.push(imported);
      }
    }
  }
  return visited;
}

describe.skipIf(!HAS_BUILT_CLIENT)(
  HAS_BUILT_CLIENT
    ? "built client bundle boundaries (.output/public/_nuxt)"
    : "built client bundle boundaries (skipped: run `pnpm build` to generate .output/public/_nuxt)",
  () => {
    it("excludes editor, validation, and admin-only code from public reader initial chunks", async () => {
      expect(existsSync(CLIENT_MANIFEST_PATH)).toBe(true);
      const loaded = (await import(pathToFileURL(CLIENT_MANIFEST_PATH).href)) as {
        default: PrecomputedManifest;
      };
      const deps = loaded.default.dependencies;

      const publicKeys = Object.keys(deps).filter((key) => {
        if (key === "layouts/public.vue") return true;
        if (
          key.startsWith("pages/") &&
          !key.startsWith("pages/admin/") &&
          key !== "pages/setup.vue"
        ) {
          return true;
        }
        const scripts = Object.values(deps[key]?.scripts ?? {});
        return scripts.some((item) => item.isEntry);
      });
      expect(publicKeys.length).toBeGreaterThan(0);

      const directPublicJs = new Set<string>();
      for (const key of publicKeys) {
        const entry = deps[key];
        for (const bucket of [entry?.scripts, entry?.preload]) {
          for (const item of Object.values(bucket ?? {})) {
            if (item.resourceType === "script" && item.file?.endsWith(".js")) {
              directPublicJs.add(item.file);
            }
          }
        }
      }

      const publicChunks = collectTransitiveStaticChunks(directPublicJs, NUXT_CLIENT_DIR);
      expect(publicChunks.size).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const file of publicChunks) {
        const code = readFileSync(join(NUXT_CLIENT_DIR, file), "utf8");
        for (const marker of FORBIDDEN_PUBLIC_BUNDLE_MARKERS) {
          if (marker.pattern.test(code)) {
            violations.push(`${file}: contains ${marker.name}`);
          }
        }
      }
      expect(violations).toEqual([]);

      // Shiki is server-only and must never appear in any built client chunk.
      const allClientJs = readdirSync(NUXT_CLIENT_DIR).filter((name) => name.endsWith(".js"));
      const shikiLeaks = allClientJs.filter((file) =>
        /@shikijs|\bshiki\b/i.test(readFileSync(join(NUXT_CLIENT_DIR, file), "utf8")),
      );
      expect(shikiLeaks).toEqual([]);
    });

    it("excludes dev-only DesignGalleryPage and /__design from production client chunks, server chunks, and manifest", () => {
      expect(existsSync(CLIENT_MANIFEST_PATH)).toBe(true);
      const manifestRaw = readFileSync(CLIENT_MANIFEST_PATH, "utf8");
      expect(DESIGN_GALLERY_LEAK_RE.test(manifestRaw)).toBe(false);

      const builtFiles = [
        ...walkBuiltFiles(NUXT_CLIENT_DIR, new Set([".js", ".mjs", ".css"])),
        ...walkBuiltFiles(NUXT_SERVER_DIR, new Set([".js", ".mjs"])),
      ];
      expect(builtFiles.length).toBeGreaterThan(0);

      const leaks = builtFiles
        .filter((file) => DESIGN_GALLERY_LEAK_RE.test(readFileSync(file, "utf8")))
        .map((file) => toPosix(relative(ROOT, file)));

      expect(leaks).toEqual([]);
    });
  },
);
