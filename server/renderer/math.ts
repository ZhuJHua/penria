import katex from "katex";
import sanitizeHtml from "sanitize-html";
import { plainText, walk } from "../../shared/editor/schema/ast";
import type { TiptapDoc } from "../../shared/schema";

const length = [/^(?:0|-?(?:\d+(?:\.\d+)?|\.\d+)(?:em|ex|pt|px|%))$/];
const color = [/^(?:#[\da-f]{3,8}|[a-z]+|var\(--red11\))$/i];
const policy: sanitizeHtml.IOptions = {
  parser: { lowerCaseTags: false, lowerCaseAttributeNames: false },
  allowedTags:
    "span math semantics annotation mrow mi mn mo ms mtext mspace mfrac msqrt mroot mstyle merror mpadded mphantom menclose msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd svg path line".split(
      " ",
    ),
  allowedAttributes: {
    span: ["class", "aria-hidden", "style", "title"],
    math: ["xmlns", "display"],
    annotation: [{ name: "encoding", values: ["application/x-tex"] }],
    mi: ["mathvariant"],
    mn: ["mathvariant"],
    mtext: ["mathvariant"],
    mo: "mathvariant stretchy symmetric fence separator form largeop movablelimits minsize maxsize lspace rspace".split(
      " ",
    ),
    mstyle: [
      "mathcolor",
      "mathbackground",
      "mathsize",
      "mathvariant",
      "scriptlevel",
      "displaystyle",
    ],
    mspace: ["width", "height", "depth"],
    mpadded: ["width", "height", "depth", "lspace", "voffset", "mathbackground"],
    mover: ["accent"],
    munder: ["accentunder"],
    munderover: ["accent", "accentunder"],
    mfrac: ["linethickness"],
    menclose: ["notation"],
    mtable: ["rowspacing", "columnspacing", "columnalign", "rowalign", "rowlines", "columnlines"],
    mtd: ["columnalign", "rowalign"],
    svg: ["xmlns", "width", "height", "viewBox", "preserveAspectRatio"],
    path: ["d"],
    line: ["x1", "y1", "x2", "y2", "stroke-width"],
  },
  allowedStyles: {
    span: {
      ...Object.fromEntries(
        "height width min-width max-width top bottom left right margin margin-left margin-right margin-top margin-bottom padding-left padding-right vertical-align font-size border-top-width border-bottom-width border-right-width border-left-width"
          .split(" ")
          .map((key) => [key, length]),
      ),
      color,
      "background-color": color,
      "border-color": color,
      position: [/^relative$/],
      "border-style": [/^(solid|dashed)$/],
    },
  },
};

export function createMathRenderer(doc: TiptapDoc) {
  const prefix = `PENRIAMATH${crypto.randomUUID().replaceAll("-", "")}`;
  const fragments: string[] = [];
  const sources: string[] = [];
  function render(source: string, displayMode: boolean) {
    const html = katex.renderToString(source, {
      displayMode,
      output: "htmlAndMathml",
      trust: false,
      throwOnError: false,
      errorColor: "var(--red11)",
      maxExpand: 1000,
      maxSize: 10,
      macros: {},
    });
    sources.push(source);
    fragments.push(sanitizeHtml(html, policy));
    return `${prefix}${fragments.length - 1}END`;
  }
  walk(doc, (node) => {
    if (node.type !== "paragraph" && node.type !== "heading") return;
    const children = node.content ?? [];
    const eligible = children.every(
      (n) =>
        (n.type === "text" || n.type === "hardBreak") &&
        !n.marks?.some((m) => m.type === "code" || m.type === "link"),
    );
    const block =
      node.type === "paragraph" &&
      eligible &&
      /^\$\$([\s\S]+?)(?<!\\)\$\$$/.exec(plainText(node).trim());
    if (block && block[1]!.trim() && !block[1]!.includes("$$")) {
      node.content = [{ type: "text", text: render(block[1]!.trim(), true) }];
      return;
    }
    for (const child of children) {
      if (child.type !== "text" || child.marks?.some((m) => m.type === "code" || m.type === "link"))
        continue;
      child.text = child.text!.replace(
        /(?<![\\$])\$(?![\s$]|\d[\d,.]*(?:\$|\s+\p{L}{2}))((?:\\[^\r\n]|[^$\\\r\n])+?)(?<!\s)\$(?![$\d])/gu,
        (_, source: string) => render(source, false),
      );
    }
  });
  const placeholder = new RegExp(`${prefix}(\\d+)END`, "g");
  return {
    display: (source: string) => render(source, true),
    source: (text: string) =>
      text.replace(placeholder, (_, index: number) => `$${sources[index]}$`),
    restore: (html: string) => html.replace(placeholder, (_, index: number) => fragments[index]!),
  };
}

export const hasRenderedMath = (html: string) =>
  /<span class="katex(?:-display|-error)?"/.test(html);
export const hasMermaidDiagram = (html: string) =>
  /<figure\b[^>]*\bdata-code-block\b[^>]*\bdata-language="mermaid"/.test(html);
