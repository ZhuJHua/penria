import { z } from "zod";

export const PENRIA_SCHEMA_VERSION = 3;
export const ruleVariants = ["solid", "dashed", "dotted", "double", "wavy", "text"] as const;
const positive = z.int().positive();
const string = z.string().nullish();
const width = z.number().min(25).max(100).nullish();
const empty = z.strictObject({});
export const safeReference = z
  .string()
  .min(1)
  .refine(
    (value) =>
      value === value.trim() &&
      !/[\\\p{Cc}]/u.test(value) &&
      !value.startsWith("//") &&
      (!/^[a-z][a-z\d+.-]*:/i.test(value) || /^(https?:\/\/|mailto:)/i.test(value)),
    "Unsafe URL",
  );
const media = { src: safeReference, name: string, mediaId: z.string().min(1).nullish() };
const cell = z.strictObject({
  colspan: positive.optional(),
  rowspan: positive.optional(),
  colwidth: z.array(z.int().nonnegative()).nullish(),
  align: z.enum(["left", "right", "center"]).nullish(),
});
const attrs = {
  doc: z.strictObject({ v: z.literal(3) }),
  text: empty,
  paragraph: empty,
  hardBreak: empty,
  heading: z.strictObject({ level: z.int().min(1).max(6) }),
  bulletList: empty,
  orderedList: z.strictObject({
    start: z.int().optional(),
    type: z.enum(["1", "a", "A", "i", "I"]).nullish(),
  }),
  listItem: empty,
  taskList: empty,
  taskItem: z.strictObject({ checked: z.boolean().optional() }),
  blockquote: empty,
  codeBlock: z.strictObject({
    language: string,
    filename: string,
    highlightLines: z.array(positive).nullish(),
  }),
  table: empty,
  tableRow: empty,
  tableCell: cell,
  tableHeader: cell,
  horizontalRule: z.strictObject({ variant: z.enum(ruleVariants).optional(), label: string }),
  image: z.strictObject({
    ...media,
    alt: string,
    widthPercent: width,
    caption: string,
    width: positive.nullish(),
    height: positive.nullish(),
  }),
  video: z.strictObject({
    ...media,
    widthPercent: width,
    poster: safeReference.nullish(),
    caption: string,
  }),
  audio: z.strictObject({
    ...media,
    title: string,
    artist: string,
    cover: safeReference.nullish(),
  }),
  attachment: z.strictObject({ ...media, mime: string, size: z.int().nonnegative().nullish() }),
  diaryLink: z.strictObject({ id: z.string().min(1), label: z.string() }),
  callout: z.strictObject({ variant: z.enum(["info", "tip", "warning", "danger"]), title: string }),
  details: z.strictObject({ open: z.boolean().optional() }),
  detailsSummary: empty,
  detailsContent: empty,
  tabs: empty,
  tabPanel: z.strictObject({ label: z.string().min(1) }),
  columns: z.strictObject({ cols: z.union([z.literal(2), z.literal(3)]) }),
  column: empty,
};
const markAttrs = {
  link: z.strictObject({ href: safeReference }),
  bold: empty,
  code: empty,
  italic: empty,
  strike: empty,
  underline: empty,
  highlight: z.strictObject({
    color: z
      .union([
        z.enum(["yellow", "green", "blue", "pink", "purple", "orange"]),
        z.string().regex(/^#[\da-f]{6}$/i),
      ])
      .nullish(),
  }),
};
type Tagged<S> = {
  [K in keyof S]: S[K] extends z.ZodType
    ? { type: K } & (Record<string, never> extends z.infer<S[K]>
        ? { attrs?: z.infer<S[K]> }
        : { attrs: z.infer<S[K]> })
    : never;
}[keyof S];
export type TiptapMark = Tagged<typeof markAttrs>;
export type TiptapNode = Tagged<typeof attrs> & {
  content?: TiptapNode[];
  text?: string;
  marks?: TiptapMark[];
};
export type TiptapDoc = Extract<TiptapNode, { type: "doc" }> & { content: TiptapNode[] };
type Kind = keyof typeof attrs;
const blocks: Kind[] = [
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
  "table",
  "horizontalRule",
  "image",
  "video",
  "audio",
  "attachment",
  "callout",
  "details",
  "tabs",
  "columns",
];
const inline: Kind[] = ["text", "hardBreak", "diaryLink"];
const children: Partial<Record<Kind, Kind[]>> = {
  doc: blocks,
  callout: blocks,
  blockquote: blocks,
  paragraph: inline,
  heading: inline,
  bulletList: ["listItem"],
  orderedList: ["listItem"],
  listItem: blocks,
  taskList: ["taskItem"],
  taskItem: blocks,
  codeBlock: ["text"],
  table: ["tableRow"],
  tableRow: ["tableCell", "tableHeader"],
  tableCell: blocks,
  tableHeader: blocks,
  details: ["detailsSummary", "detailsContent"],
  detailsSummary: inline,
  detailsContent: blocks,
  tabs: ["tabPanel"],
  tabPanel: blocks,
  columns: ["column"],
  column: blocks,
};
const nodeShape = z.strictObject({
  type: z.string(),
  attrs: z.unknown().optional(),
  marks: z.array(z.unknown()).optional(),
  content: z.array(z.unknown()).optional(),
  text: z.string().min(1).optional(),
});
const markShape = z.strictObject({ type: z.string(), attrs: z.unknown().optional() });
const defaults = {
  maxBytes: 2_097_152,
  maxDepth: 64,
  maxNodes: 50_000,
  maxTableSpan: 64,
  maxCodeLength: 100_000,
};
type Path = (string | number)[];
function jsonPath(path: Path) {
  return path.reduce<string>((s, k) => (typeof k === "number" ? `${s}[${k}]` : `${s}.${k}`), "$");
}

function issue(path: Path, message: string) {
  return { path: jsonPath(path), segments: path, message };
}
function checkMarks(marks: unknown[], path: Path, allowed: boolean) {
  const seen = new Set<string>();
  for (const [i, m] of marks.entries()) {
    const at = [...path, "marks", i],
      mark = markShape.safeParse(m);
    if (!mark.success) return issue(at, mark.error.issues[0]!.message);
    const name = mark.data.type as keyof typeof markAttrs;
    if (!Object.hasOwn(markAttrs, name)) return issue(at, `Unknown mark: ${name}`);
    if (!allowed || seen.has(name) || (name === "code" && seen.size) || seen.has("code"))
      return issue(at, "Incompatible mark");
    seen.add(name);
    const result = markAttrs[name].safeParse(mark.data.attrs === undefined ? {} : mark.data.attrs);
    if (!result.success)
      return issue(
        [...at, "attrs", ...(result.error.issues[0]!.path as Path)],
        result.error.issues[0]!.message,
      );
  }
}

function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return bytes;
}

export function validateTiptapDoc(input: unknown, limits: Partial<typeof defaults> = {}) {
  const limit = { ...defaults, ...limits };
  let count = 0;

  function check(
    raw: unknown,
    path: Path,
    depth: number,
    allowed: Kind[],
    firstParagraph = false,
    plain = false,
  ): ReturnType<typeof issue> | undefined {
    if (depth > limit.maxDepth) return issue(path, "Document exceeds depth limit");
    if (++count > limit.maxNodes) return issue(path, "Document exceeds node count limit");

    const parsed = nodeShape.safeParse(raw);
    if (!parsed.success) {
      return issue(
        [...path, ...(parsed.error.issues[0]!.path as Path)],
        parsed.error.issues[0]!.message,
      );
    }

    const n = parsed.data;
    const type = n.type as Kind;
    if (!Object.hasOwn(attrs, type)) return issue(path, `Unknown node: ${type}`);
    if (!allowed.includes(type) || (firstParagraph && type !== "paragraph")) {
      return issue(path, `Unexpected ${type}`);
    }

    const a = attrs[type].safeParse(n.attrs === undefined ? {} : n.attrs);
    if (!a.success) {
      return issue(
        [...path, "attrs", ...(a.error.issues[0]!.path as Path)],
        a.error.issues[0]!.message,
      );
    }

    if ((type === "text") !== (n.text !== undefined)) {
      return issue([...path, "text"], "Only text nodes carry nonempty text");
    }

    for (const key of ["colspan", "rowspan"] as const) {
      const values = a.data as { colspan?: number; rowspan?: number };
      if ((values[key] ?? 1) > limit.maxTableSpan) {
        return issue([...path, "attrs", key], "Table span exceeds limit");
      }
    }

    const markError = checkMarks(n.marks ?? [], path, inline.includes(type) && !plain);
    if (markError) return markError;

    const permitted = children[type];
    if (
      permitted &&
      !["paragraph", "heading", "detailsSummary", "codeBlock", "tableRow"].includes(type) &&
      !n.content?.length
    ) {
      return issue([...path, "content"], "Expected child nodes");
    }

    if (type === "details") {
      const items = n.content ?? [];
      if (
        items.length !== 2 ||
        (items[0] as { type?: unknown } | undefined)?.type !== "detailsSummary" ||
        (items[1] as { type?: unknown } | undefined)?.type !== "detailsContent"
      ) {
        return issue(
          [...path, "content"],
          "Details must contain detailsSummary and detailsContent",
        );
      }
    }

    if (type === "columns") {
      const cols = (a.data as { cols: 2 | 3 }).cols;
      if ((n.content?.length ?? 0) !== cols) {
        return issue([...path, "content"], `Columns must contain exactly ${cols} column nodes`);
      }
    }

    let codeLength = 0;
    for (const [i, child] of (n.content ?? []).entries()) {
      const at = [...path, "content", i];
      const error = check(
        child,
        at,
        depth + 1,
        permitted ?? [],
        i === 0 && (type === "listItem" || type === "taskItem"),
        type === "codeBlock",
      );
      if (error) return error;

      if (type === "codeBlock") {
        codeLength += (child as { text: string }).text.length;
        if (codeLength > limit.maxCodeLength) return issue(at, "Code block exceeds limit");
      }
    }
  }

  const error = check(input, [], 0, ["doc"]);
  if (error) return { success: false as const, error };
  if (utf8ByteLength(JSON.stringify(input)) > limit.maxBytes) {
    return { success: false as const, error: issue([], "Document exceeds byte limit") };
  }
  return { success: true as const, data: input as TiptapDoc };
}
