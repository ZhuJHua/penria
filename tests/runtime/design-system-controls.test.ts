import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parse as parseSfc } from "vue/compiler-sfc";

const ROOT = resolve(import.meta.dirname, "../..");
const SCAN_EXTENSIONS = new Set([".ts", ".vue"]);

export type ControlLeakKind =
  | "raw-dialog"
  | "raw-select"
  | "raw-input"
  | "raw-textarea"
  | "raw-button"
  | "native-title-attr"
  | "window-confirm"
  | "create-element-select"
  | "dom-title-assignment"
  | "alert-dialog-action";

export interface ControlLeakViolation {
  file: string;
  line: number;
  kind: ControlLeakKind;
  detail: string;
}

interface TemplatePropNode {
  type?: number;
  name?: string;
  loc?: { start?: { line?: number } };
  arg?: { type?: number; content?: string };
}

interface TemplateAstNode {
  type?: number;
  tag?: string;
  tagType?: number;
  loc?: { start?: { line?: number } };
  props?: TemplatePropNode[];
  children?: unknown[];
}

function toPosix(path: string): string {
  return path.split("\\").join("/");
}

function isCommentFormFile(filePath: string): boolean {
  const normalized = toPosix(filePath);
  return normalized === "CommentForm.vue" || normalized.endsWith("/CommentForm.vue");
}

function hasAttributeOrBinding(el: TemplateAstNode, attrName: string): TemplatePropNode | null {
  for (const prop of el.props ?? []) {
    if (prop.type === 6 && prop.name === attrName) {
      return prop;
    }
    if (
      prop.type === 7 &&
      prop.name === "bind" &&
      prop.arg?.type === 4 &&
      prop.arg.content === attrName
    ) {
      return prop;
    }
  }
  return null;
}

function walkTemplateElements(sfcSource: string, visitor: (el: TemplateAstNode) => void): void {
  const ast = parseSfc(sfcSource).descriptor.template?.ast;
  if (!ast) return;

  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const el = node as TemplateAstNode;
    if (el.type === 1 && typeof el.tag === "string") {
      visitor(el);
    }
    if (Array.isArray(el.children)) {
      for (const child of el.children) visit(child);
    }
  };
  visit(ast);
}

/** Detects raw `<dialog>` elements in Vue SFC templates. */
export function findRawDialogTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType === 0 && el.tag === "dialog") {
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "raw-dialog",
        detail: "raw <dialog> tag (use Reka UI <Dialog> or <ConfirmDialog>)",
      });
    }
  });
  return violations;
}

/** (a) Detects raw `<select>` elements in Vue SFC templates. */
export function findRawSelectTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType === 0 && el.tag === "select") {
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "raw-select",
        detail: "raw <select> tag (use <Select>)",
      });
    }
  });
  return violations;
}

/**
 * (b) Detects raw `<input>` elements in Vue SFC templates.
 * Exempts ONLY the `data-honeypot` anti-spam hidden input in `CommentForm.vue`.
 */
export function findRawInputTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const allowHoneypot = isCommentFormFile(file);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType === 0 && el.tag === "input") {
      if (allowHoneypot && hasAttributeOrBinding(el, "data-honeypot")) {
        return;
      }
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "raw-input",
        detail:
          "raw <input> tag (use <Input>, <PasswordInput>, <SearchInput>, <NumberInput>, <FilePicker>, <Checkbox>, <Switch>, or <RadioGroup>)",
      });
    }
  });
  return violations;
}

/** (c) Detects raw `<textarea>` elements in Vue SFC templates. */
export function findRawTextareaTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType === 0 && el.tag === "textarea") {
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "raw-textarea",
        detail: "raw <textarea> tag (use <Textarea>)",
      });
    }
  });
  return violations;
}

/** (d) Detects raw `<button>` elements in Vue SFC templates. */
export function findRawButtonTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType === 0 && el.tag === "button") {
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "raw-button",
        detail: "raw <button> tag (use <Button>, <IconButton>, or <EditorToolButton>)",
      });
    }
  });
  return violations;
}

/**
 * (e) Detects native HTML `title` attributes and `:title` bindings on lowercase HTML/SVG tags,
 * while allowing `title` / `:title` props on PascalCase Vue components (e.g. `<Dialog>`).
 */
export function findNativeHtmlTitleAttrs(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tagType !== 0 || !el.tag || !/^[a-z]/.test(el.tag)) return;
    const titleProp = hasAttributeOrBinding(el, "title");
    if (titleProp) {
      violations.push({
        file,
        line: titleProp.loc?.start?.line ?? el.loc?.start?.line ?? 1,
        kind: "native-title-attr",
        detail: `native HTML title attribute on <${el.tag}> (use <Tooltip>)`,
      });
    }
  });
  return violations;
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function collectObjectLiteralIdentifiers(sf: ts.SourceFile): Set<string> {
  const plainObjects = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrapExpression(node.initializer);
      if (ts.isObjectLiteralExpression(init)) {
        plainObjects.add(node.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return plainObjects;
}

function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return (
    kind === ts.SyntaxKind.EqualsToken ||
    kind === ts.SyntaxKind.BarBarEqualsToken ||
    kind === ts.SyntaxKind.QuestionQuestionEqualsToken ||
    kind === ts.SyntaxKind.AmpersandAmpersandEqualsToken
  );
}

/**
 * (f) Detects `window.confirm(`, `createElement("select")`, and DOM `.title =` /
 * `.setAttribute("title", ...)` tooltip assignments in TypeScript AST.
 */
export function findScriptControlLeaks(
  sourceText: string,
  filePath = "anonymous.ts",
  lineOffset = 0,
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const plainObjectIds = collectObjectLiteralIdentifiers(sf);
  const violations: ControlLeakViolation[] = [];

  const lineOf = (node: ts.Node): number =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 + lineOffset;

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = unwrapExpression(node.expression);

      // window.confirm(...) / globalThis.confirm(...) / self.confirm(...)
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "confirm" &&
        ts.isIdentifier(callee.expression) &&
        (callee.expression.text === "window" ||
          callee.expression.text === "globalThis" ||
          callee.expression.text === "self")
      ) {
        violations.push({
          file,
          line: lineOf(node),
          kind: "window-confirm",
          detail: `${callee.expression.text}.confirm() call (use <ConfirmDialog> or useLeaveConfirm)`,
        });
      }

      // document.createElement("select") / createElement("select")
      const isCreateElement =
        (ts.isPropertyAccessExpression(callee) && callee.name.text === "createElement") ||
        (ts.isIdentifier(callee) && callee.text === "createElement");
      const firstArg = node.arguments[0];
      if (
        isCreateElement &&
        firstArg &&
        (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) &&
        firstArg.text.toLowerCase() === "select"
      ) {
        violations.push({
          file,
          line: lineOf(node),
          kind: "create-element-select",
          detail: 'createElement("select") call (use <Select> or custom Paper & Ink menu)',
        });
      }

      // el.setAttribute("title", ...)
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "setAttribute" &&
        firstArg &&
        (ts.isStringLiteral(firstArg) || ts.isNoSubstitutionTemplateLiteral(firstArg)) &&
        firstArg.text.toLowerCase() === "title"
      ) {
        violations.push({
          file,
          line: lineOf(node),
          kind: "dom-title-assignment",
          detail: 'setAttribute("title", ...) assignment (use <Tooltip>)',
        });
      }
    } else if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
      const lhs = unwrapExpression(node.left);
      if (ts.isPropertyAccessExpression(lhs) && lhs.name.text === "title") {
        const target = unwrapExpression(lhs.expression);
        const isDocumentTitle = ts.isIdentifier(target) && target.text === "document";
        const isDatasetTitle =
          ts.isPropertyAccessExpression(target) && target.name.text === "dataset";
        const isPlainObjectDto = ts.isIdentifier(target) && plainObjectIds.has(target.text);

        if (!isDocumentTitle && !isDatasetTitle && !isPlainObjectDto) {
          violations.push({
            file,
            line: lineOf(node),
            kind: "dom-title-assignment",
            detail: `DOM .title assignment (${lhs.getText(sf)} = ...) (use <Tooltip>)`,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

/**
 * Detects forbidden `<AlertDialogAction>` / `<alert-dialog-action>` tags in Vue SFC templates.
 * `AlertDialogAction` automatically closes `AlertDialogRoot` on click, racing with confirm handlers.
 */
export function findAlertDialogActionTemplateTags(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const violations: ControlLeakViolation[] = [];
  walkTemplateElements(sfcSource, (el) => {
    if (el.tag === "AlertDialogAction" || el.tag?.toLowerCase() === "alert-dialog-action") {
      violations.push({
        file,
        line: el.loc?.start?.line ?? 1,
        kind: "alert-dialog-action",
        detail:
          'forbidden <AlertDialogAction> tag (use <Button @click="...">; AlertDialogAction auto-closes AlertDialogRoot on click)',
      });
    }
  });
  return violations;
}

/**
 * Detects imports, re-exports, property accesses, and identifier references to `AlertDialogAction`
 * in TypeScript and Vue `<script>` blocks.
 */
export function findAlertDialogActionScriptUsages(
  sourceText: string,
  filePath = "anonymous.ts",
  lineOffset = 0,
): ControlLeakViolation[] {
  const file = toPosix(filePath);
  const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const violations: ControlLeakViolation[] = [];

  const lineOf = (node: ts.Node): number =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 + lineOffset;

  const visit = (node: ts.Node) => {
    if (ts.isImportSpecifier(node)) {
      const imported = node.propertyName ?? node.name;
      if (imported.text === "AlertDialogAction") {
        violations.push({
          file,
          line: lineOf(node),
          kind: "alert-dialog-action",
          detail:
            'forbidden AlertDialogAction import (use <Button @click="...">; AlertDialogAction auto-closes AlertDialogRoot on click)',
        });
        return;
      }
    } else if (ts.isExportSpecifier(node)) {
      const exported = node.propertyName ?? node.name;
      if (exported.text === "AlertDialogAction") {
        violations.push({
          file,
          line: lineOf(node),
          kind: "alert-dialog-action",
          detail: "forbidden AlertDialogAction export",
        });
        return;
      }
    } else if (ts.isPropertyAccessExpression(node) && node.name.text === "AlertDialogAction") {
      violations.push({
        file,
        line: lineOf(node),
        kind: "alert-dialog-action",
        detail: `forbidden AlertDialogAction access (${node.getText(sf)})`,
      });
      visit(node.expression);
      return;
    } else if (
      ts.isElementAccessExpression(node) &&
      (ts.isStringLiteral(node.argumentExpression) ||
        ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)) &&
      node.argumentExpression.text === "AlertDialogAction"
    ) {
      violations.push({
        file,
        line: lineOf(node),
        kind: "alert-dialog-action",
        detail: `forbidden AlertDialogAction access (${node.getText(sf)})`,
      });
      visit(node.expression);
      return;
    } else if (ts.isIdentifier(node) && node.text === "AlertDialogAction") {
      violations.push({
        file,
        line: lineOf(node),
        kind: "alert-dialog-action",
        detail: "forbidden AlertDialogAction reference",
      });
      return;
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

/** Scans a Vue SFC or TypeScript source for any `AlertDialogAction` tags, imports, or usages. */
export function findAlertDialogActionUsages(
  source: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  if (!filePath.endsWith(".vue")) {
    return findAlertDialogActionScriptUsages(source, filePath);
  }

  const violations: ControlLeakViolation[] = [
    ...findAlertDialogActionTemplateTags(source, filePath),
  ];

  const { descriptor } = parseSfc(source);
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (block?.content.trim()) {
      const lineOffset = (block.loc.start.line ?? 1) - 1;
      violations.push(...findAlertDialogActionScriptUsages(block.content, filePath, lineOffset));
    }
  }

  return violations.sort((a, b) => a.line - b.line);
}

/** Scans an entire Vue SFC (both `<template>` and `<script>` / `<script setup>`) for control leaks. */
export function findVueControlLeaks(
  sfcSource: string,
  filePath = "anonymous.vue",
): ControlLeakViolation[] {
  const violations: ControlLeakViolation[] = [
    ...findRawDialogTags(sfcSource, filePath),
    ...findRawSelectTags(sfcSource, filePath),
    ...findRawInputTags(sfcSource, filePath),
    ...findRawTextareaTags(sfcSource, filePath),
    ...findRawButtonTags(sfcSource, filePath),
    ...findNativeHtmlTitleAttrs(sfcSource, filePath),
  ];

  const { descriptor } = parseSfc(sfcSource);
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (block?.content.trim()) {
      const lineOffset = (block.loc.start.line ?? 1) - 1;
      violations.push(...findScriptControlLeaks(block.content, filePath, lineOffset));
    }
  }

  return violations.sort((a, b) => a.line - b.line);
}

export function scanFileForControlLeaks(filePath: string, rootDir = ROOT): ControlLeakViolation[] {
  const rel = toPosix(relative(rootDir, filePath));
  const raw = readFileSync(filePath, "utf8");
  if (filePath.endsWith(".vue")) {
    return findVueControlLeaks(raw, rel);
  }
  return findScriptControlLeaks(raw, rel);
}

function walkProductFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkProductFiles(full));
    } else if (
      entry.isFile() &&
      SCAN_EXTENSIONS.has(extname(entry.name)) &&
      !entry.name.endsWith(".test.ts")
    ) {
      results.push(full);
    }
  }
  return results;
}

export function collectProductControlScanFiles(rootDir = ROOT): string[] {
  const targetDirs = [
    "app/layouts",
    "app/components/public",
    "app/components/admin",
    "app/components/editor",
    "app/pages",
    "app/lib",
    "app/utils",
  ];
  const files: string[] = [];
  for (const relDir of targetDirs) {
    for (const fullPath of walkProductFiles(join(rootDir, relDir))) {
      const rel = toPosix(relative(rootDir, fullPath));
      // Invisible offscreen clipboard fallback textarea in app/utils/copy.ts is explicitly exempt.
      if (rel === "app/utils/copy.ts") continue;
      files.push(fullPath);
    }
  }
  return files.sort();
}

export function collectAllAppScanFiles(rootDir = ROOT): string[] {
  return walkProductFiles(join(rootDir, "app")).sort();
}

function formatViolations(violations: readonly ControlLeakViolation[]): string[] {
  return violations.map((v) => `${v.file}:${v.line} [${v.kind}] ${v.detail}`);
}

describe("design-system control leak AST detectors", () => {
  it("detects raw <dialog>, <select>, <textarea>, and <button> tags in Vue templates", () => {
    const sfc = `
<template>
  <div>
    <dialog open><p>Legacy modal</p></dialog>
    <select name="cat"><option value="a">A</option></select>
    <textarea rows="3" />
    <button type="button">Save</button>
    <Dialog :open="true" title="Canonical Modal" />
    <Select :options="[]" :model-value="null" />
    <Textarea model-value="" />
    <Button>Paper Button</Button>
  </div>
</template>
`;
    expect(findRawDialogTags(sfc, "Sample.vue")).toHaveLength(1);
    expect(findRawSelectTags(sfc, "Sample.vue")).toHaveLength(1);
    expect(findRawTextareaTags(sfc, "Sample.vue")).toHaveLength(1);
    expect(findRawButtonTags(sfc, "Sample.vue")).toHaveLength(1);

    const all = findVueControlLeaks(sfc, "Sample.vue");
    expect(all.map((v) => v.kind)).toEqual([
      "raw-dialog",
      "raw-select",
      "raw-textarea",
      "raw-button",
    ]);
  });

  it("detects raw <input> tags while exempting ONLY data-honeypot inside CommentForm.vue", () => {
    const honeypotOnly = `
<template>
  <form>
    <input data-honeypot name="websiteTrap" type="text" tabindex="-1" autocomplete="off">
    <Input model-value="Reader" />
  </form>
</template>
`;
    expect(
      findRawInputTags(honeypotOnly, "app/components/public/comments/CommentForm.vue"),
    ).toEqual([]);

    // Same data-honeypot attribute in any other component is NOT exempt.
    expect(findRawInputTags(honeypotOnly, "app/components/admin/LoginView.vue")).toHaveLength(1);

    // Non-honeypot <input> inside CommentForm.vue is still flagged.
    const mixedCommentForm = `
<template>
  <form>
    <input data-honeypot name="websiteTrap" type="text">
    <input name="authorName" type="text">
  </form>
</template>
`;
    const leaks = findRawInputTags(
      mixedCommentForm,
      "app/components/public/comments/CommentForm.vue",
    );
    expect(leaks).toHaveLength(1);
    expect(leaks[0]?.line).toBe(5);
  });

  it("detects native HTML title / :title on lowercase elements while allowing PascalCase component props", () => {
    const sfc = `
<template>
  <div>
    <button type="button" title="Save">Save</button>
    <a href="/rss.xml" :title="rssLabel">RSS</a>
    <span title="Pinned">Pin</span>
    <svg viewBox="0 0 16 16" :title="iconTitle"><title>Accessible SVG Title Element</title></svg>
    <Dialog :open="true" title="Allowed Static Prop" />
    <ConfirmDialog :open="false" :title="dynamicDialogTitle" message="Body" />
  </div>
</template>
`;
    const titleLeaks = findNativeHtmlTitleAttrs(sfc, "Toolbar.vue");
    expect(titleLeaks.map((v) => v.line)).toEqual([4, 5, 6, 7]);
  });

  it("detects window.confirm, createElement('select'), and DOM .title assignments in TypeScript and Vue scripts", () => {
    const script = `
const patch: Record<string, string> = {};
patch.title = "Allowed DTO property assignment";
document.title = "Allowed Document Title";
const card = document.createElement("div");
card.dataset.title = "Allowed data-title attribute";

if (window.confirm("Leave without saving?")) {
  const select = document.createElement("select");
  const toggleBtn = document.createElement("button");
  toggleBtn.title = "Toggle details";
  select.setAttribute("title", "Pick language");
}
`;
    const leaks = findScriptControlLeaks(script, "app/lib/editor/sample.ts");
    expect(leaks.map((v) => v.kind)).toEqual([
      "window-confirm",
      "create-element-select",
      "dom-title-assignment",
      "dom-title-assignment",
    ]);
  });

  it("detects forbidden AlertDialogAction template tags, imports, and script usages while allowing other AlertDialog primitives", () => {
    const sfc = `
<script setup lang="ts">
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogRoot,
} from "reka-ui";
// AlertDialogAction in a comment is ignored.
const label = "AlertDialogAction";
</script>

<template>
  <AlertDialogRoot :open="true">
    <AlertDialogContent>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction as-child><button type="button">Confirm</button></AlertDialogAction>
      <alert-dialog-action>Confirm kebab</alert-dialog-action>
    </AlertDialogContent>
  </AlertDialogRoot>
</template>
`;
    const sfcViolations = findAlertDialogActionUsages(sfc, "app/components/ui/ConfirmDialog.vue");
    expect(sfcViolations.map((v) => ({ line: v.line, kind: v.kind }))).toEqual([
      { line: 4, kind: "alert-dialog-action" },
      { line: 17, kind: "alert-dialog-action" },
      { line: 18, kind: "alert-dialog-action" },
    ]);

    const tsSource = `
import { AlertDialogAction as ConfirmAction } from "reka-ui";
import * as Reka from "reka-ui";
import { h } from "vue";

export const views = [
  h(ConfirmAction),
  h(Reka.AlertDialogAction),
  h(Reka["AlertDialogAction"]),
  h(AlertDialogAction),
];
`;
    const tsViolations = findAlertDialogActionUsages(tsSource, "app/lib/sample.ts");
    expect(tsViolations.map((v) => ({ line: v.line, kind: v.kind }))).toEqual([
      { line: 2, kind: "alert-dialog-action" },
      { line: 8, kind: "alert-dialog-action" },
      { line: 9, kind: "alert-dialog-action" },
      { line: 10, kind: "alert-dialog-action" },
    ]);

    const cleanSfc = `
<script setup lang="ts">
import { AlertDialogCancel, AlertDialogContent, AlertDialogRoot } from "reka-ui";
</script>
<template>
  <AlertDialogRoot :open="true">
    <AlertDialogContent>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
    </AlertDialogContent>
  </AlertDialogRoot>
</template>
`;
    expect(findAlertDialogActionUsages(cleanSfc, "app/components/ui/ConfirmDialog.vue")).toEqual(
      [],
    );
  });

  it("keeps app/components/design/** free of raw system controls and native HTML titles", () => {
    const designFiles = walkProductFiles(join(ROOT, "app/components/design"));
    expect(designFiles.length).toBeGreaterThan(0);

    const violations = designFiles.flatMap((file) => scanFileForControlLeaks(file));
    expect(formatViolations(violations)).toEqual([]);
  });

  it("keeps unused Popover.vue removed while DateFieldShell uses Reka Popover primitives directly", () => {
    expect(existsSync(join(ROOT, "app/components/ui/Popover.vue"))).toBe(false);
    const uiIndex = readFileSync(join(ROOT, "app/components/ui/index.ts"), "utf8");
    expect(uiIndex).not.toContain("Popover.vue");
  });
});

describe("product zero-system-control-leak enforcement", () => {
  it("forbids raw <dialog>/<select>/<input>/<textarea>/<button>, native HTML titles, window.confirm, createElement('select'), and DOM .title assignments across product surfaces", () => {
    const files = collectProductControlScanFiles(ROOT);
    expect(files.length).toBeGreaterThan(0);

    const violations = files.flatMap((file) => scanFileForControlLeaks(file, ROOT));
    expect(formatViolations(violations)).toEqual([]);
  });

  it("forbids AlertDialogAction tags, imports, and usages across all of app/** (including app/components/ui/**)", () => {
    const appFiles = collectAllAppScanFiles(ROOT);
    expect(appFiles.length).toBeGreaterThan(0);
    expect(appFiles.map((file) => toPosix(relative(ROOT, file)))).toContain(
      "app/components/ui/ConfirmDialog.vue",
    );

    const violations = appFiles.flatMap((file) => {
      const rel = toPosix(relative(ROOT, file));
      return findAlertDialogActionUsages(readFileSync(file, "utf8"), rel);
    });
    expect(formatViolations(violations)).toEqual([]);
  });
});
