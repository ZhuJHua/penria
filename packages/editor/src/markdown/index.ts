import type { TiptapDoc, TiptapNode } from "@penria/schema";
import { type MediaNode, plainText } from "../schema/ast";

const escapeMarkdown = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replace(/([\\`*_~[\]|])/g, "\\$1");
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
export function docToMarkdown(
  doc: TiptapDoc,
  options: {
    mediaPath?: (node: MediaNode) => string;
    rewriteUrl?: (url: string) => string;
  } = {},
) {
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
              const href = options.rewriteUrl?.(mark.attrs.href) ?? mark.attrs.href;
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
      case "paragraph":
        return inline();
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
        const src = options.mediaPath?.(n) ?? options.rewriteUrl?.(n.attrs.src) ?? n.attrs.src;
        const label = n.attrs.name ?? n.attrs.src;
        const link = `${n.type === "image" ? "!" : ""}[${escapeMarkdown(label)}](${destination(src)})`;
        if (n.type === "image" && n.attrs.caption) {
          return `${link}\n\n${escapeMarkdown(n.attrs.caption)}`;
        }
        if (n.type === "video" && n.attrs.poster) {
          const poster = options.rewriteUrl?.(n.attrs.poster) ?? n.attrs.poster;
          return `${link}\n\n![${escapeMarkdown(label)}](${destination(poster)})`;
        }
        return link;
      }
      case "callout":
        return quote(
          `[!${n.attrs.variant.toUpperCase()}]${n.attrs.title ? ` ${escapeMarkdown(n.attrs.title)}` : ""}\n${blocks()}`,
        );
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
