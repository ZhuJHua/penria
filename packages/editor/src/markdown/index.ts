import type { TiptapDoc, TiptapNode } from "@penria/schema";
import { type MediaNode, plainText } from "../schema/ast";

export { markdownToPenriaDoc } from "./parse";

const escapeMarkdown = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/([\\`*_~[\]|])/g, "\\$1");
const escapeBracket = (value: string) => value.replace(/([\\\]])/g, "\\$1");
const quoteAttr = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
const destination = (value: string) =>
  value.replace(/[\s<>()\\]/gu, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
function fence(value: string, min: number) {
  let length = min;
  for (const [run] of value.matchAll(/`+/g)) length = Math.max(length, run.length + 1);
  return "`".repeat(length);
}
const quote = (text: string) =>
  text
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

function containerColonDepth(node: TiptapNode): number {
  let childMax = 0;
  for (const child of node.content ?? []) {
    childMax = Math.max(childMax, containerColonDepth(child));
  }
  switch (node.type) {
    case "details":
    case "tabPanel":
    case "column":
      return Math.max(3, childMax + 1);
    case "tabs":
    case "columns":
      return Math.max(4, childMax + 1);
    default:
      return childMax;
  }
}

function formatDirectiveAttrs(entries: [string, string | number | boolean | null | undefined][]) {
  const parts: string[] = [];
  for (const [key, val] of entries) {
    if (val === undefined || val === null || val === false || val === "") continue;
    if (val === true) parts.push(key);
    else if (typeof val === "number") parts.push(`${key}=${val}`);
    else parts.push(`${key}=${quoteAttr(val)}`);
  }
  return parts.length > 0 ? `{${parts.join(" ")}}` : "";
}

export function docToMarkdown(
  doc: TiptapDoc,
  options: {
    dialect?: "portable" | "penria";
    mediaPath?: (node: MediaNode) => string;
    rewriteUrl?: (url: string) => string;
  } = {},
) {
  const penria = options.dialect === "penria";
  const rewrite = (url: string) => options.rewriteUrl?.(url) ?? url;

  function render(n: TiptapNode): string {
    const children = n.content ?? [];
    const inline = () => children.map(render).join("");
    const blocks = () => children.map(render).join("\n\n");
    switch (n.type) {
      case "text": {
        const raw = n.text!;
        let text = escapeMarkdown(raw);
        for (const mark of (n.marks ?? []).toReversed()) {
          switch (mark.type) {
            case "code": {
              const delimiter = fence(raw, 1),
                pad = /^`|`$|^ .* $/s.test(raw) ? " " : "";
              text = delimiter + pad + raw + pad + delimiter;
              break;
            }
            case "link": {
              const href = rewrite(mark.attrs.href);
              text = `[${text}](${destination(href)})`;
              break;
            }
            case "underline":
              text = `<u>${text}</u>`;
              break;
            default: {
              const wrap = { bold: "**", italic: "*", strike: "~~", highlight: "==" }[mark.type];
              text = wrap + text + wrap;
            }
          }
        }
        return text;
      }
      case "paragraph": {
        const body = inline();
        return penria && /^:{2,}/.test(body) ? `\\${body}` : body;
      }
      case "hardBreak":
        return "  \n";
      case "heading":
        return `${"#".repeat(n.attrs.level)} ${inline()}`;
      case "diaryLink":
        return escapeMarkdown(n.attrs.label);
      case "horizontalRule":
        return n.attrs?.variant === "text" && n.attrs.label
          ? `---\n\n${escapeMarkdown(n.attrs.label)}\n\n---`
          : "---";
      case "image":
      case "video":
      case "audio":
      case "attachment": {
        const src = options.mediaPath?.(n) ?? rewrite(n.attrs.src);
        if (penria && n.type === "audio") {
          const cover = n.attrs.cover ? rewrite(n.attrs.cover) : null;
          const title = n.attrs.title ?? n.attrs.name ?? null;
          return `::audio${formatDirectiveAttrs([
            ["src", src],
            ["title", title],
            ["artist", n.attrs.artist],
            ["cover", cover],
          ])}`;
        }
        if (penria && n.type === "video") {
          const poster = n.attrs.poster ? rewrite(n.attrs.poster) : null;
          return `::video${formatDirectiveAttrs([
            ["src", src],
            ["poster", poster],
            ["width", n.attrs.widthPercent ?? null],
            ["caption", n.attrs.caption],
          ])}`;
        }
        const label = n.attrs.name ?? n.attrs.src;
        const link = `${n.type === "image" ? "!" : ""}[${escapeMarkdown(label)}](${destination(src)})`;
        if (n.type === "image" && n.attrs.caption) {
          return `${link}\n\n${escapeMarkdown(n.attrs.caption)}`;
        }
        if (n.type === "video" && n.attrs.poster) {
          const poster = rewrite(n.attrs.poster);
          return `${link}\n\n![${escapeMarkdown(label)}](${destination(poster)})`;
        }
        return link;
      }
      case "callout":
        return quote(
          `[!${n.attrs.variant.toUpperCase()}]${n.attrs.title ? ` ${escapeMarkdown(n.attrs.title)}` : ""}\n${blocks()}`,
        );
      case "details": {
        const colons = ":".repeat(containerColonDepth(n));
        const summaryNode = children[0];
        const contentNode = children[1];
        const title = summaryNode ? plainText(summaryNode).trim() : "";
        const attrs = n.attrs?.open ? "{open}" : "";
        const body = contentNode ? render(contentNode) : "";
        return `${colons}details[${escapeBracket(title)}]${attrs}\n\n${body}\n\n${colons}`;
      }
      case "detailsSummary":
        return inline();
      case "detailsContent":
        return blocks();
      case "tabs": {
        const colons = ":".repeat(containerColonDepth(n));
        return `${colons}tabs\n\n${blocks()}\n\n${colons}`;
      }
      case "tabPanel": {
        const colons = ":".repeat(containerColonDepth(n));
        return `${colons}tab[${escapeBracket(n.attrs.label)}]\n\n${blocks()}\n\n${colons}`;
      }
      case "columns": {
        const colons = ":".repeat(containerColonDepth(n));
        return `${colons}columns{cols=${n.attrs.cols}}\n\n${blocks()}\n\n${colons}`;
      }
      case "column": {
        const colons = ":".repeat(containerColonDepth(n));
        return `${colons}column\n\n${blocks()}\n\n${colons}`;
      }
      case "blockquote":
        return quote(blocks());
      case "codeBlock": {
        const code = plainText(n),
          delimiter = fence(code, 3),
          lang = n.attrs?.language?.replace(/[^\w+#.-]/g, "") ?? "";
        const title = n.attrs?.filename
          ? ` title=${JSON.stringify(n.attrs.filename).replaceAll("`", "\\u0060")}`
          : "";
        return `${delimiter}${lang}${title}\n${code}\n${delimiter}`;
      }
      case "orderedList":
      case "taskList":
      case "bulletList":
        return children
          .map((item, i) => {
            const prefix = n.type === "orderedList" ? `${(n.attrs?.start ?? 1) + i}. ` : "- ";
            const check = item.type === "taskItem" ? `[${item.attrs?.checked ? "x" : " "}] ` : "";
            return prefix + check + render(item).replaceAll("\n", `\n${" ".repeat(prefix.length)}`);
          })
          .join("\n");
      case "table": {
        const rows = children.map(render);
        rows.splice(1, 0, `| ${(children[0]?.content ?? []).map(() => "---").join(" | ")} |`);
        return rows.join("\n");
      }
      case "tableRow":
        return `| ${children.map(render).join(" | ")} |`;
      case "tableHeader":
      case "tableCell":
        return blocks().replaceAll("\n", "<br>");
      case "listItem":
      case "taskItem":
      case "doc":
        return blocks();
    }
  }
  return render(doc);
}
