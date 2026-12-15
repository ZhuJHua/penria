import { Node, type NodeConfig } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import Link from "@tiptap/extension-link";
import { TableKit } from "@tiptap/extension-table";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import StarterKit from "@tiptap/starter-kit";

export { PENRIA_SCHEMA_VERSION as TIPTAP_DOC_VERSION } from "@penria/schema";
export {
  countTextWords,
  extractDiaryLinkIds,
  extractLeadHeading,
  extractLocalMediaId,
  extractMediaIds,
  extractReferencedMediaIds,
  plainText,
  rewriteMediaSources,
} from "./ast";

const fields = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, { default: null }]));
export const PenriaDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "block+",
  addAttributes: () => ({ v: { default: 3 } }),
});
export const PenriaCodeBlock = Node.create({
  name: "codeBlock",
  group: "block",
  content: "text*",
  code: true,
  marks: "",
  defining: true,
  addAttributes: () => fields("language", "filename", "highlightLines"),
  parseHTML: () => [{ tag: "pre", preserveWhitespace: "full" }],
  renderHTML: () => ["pre", ["code", 0]],
});
export const PenriaHorizontalRule = Node.create({
  name: "horizontalRule",
  group: "block",
  atom: true,
  addAttributes: () => ({ variant: { default: "solid" }, label: { default: null } }),
  parseHTML: () => [{ tag: "hr" }],
  renderHTML: ({ node: { attrs: a } }) =>
    a.variant === "text"
      ? ["div", { role: "separator", "data-variant": "text" }, ["span", {}, a.label ?? ""]]
      : ["hr", { "data-variant": a.variant }],
});
type OutputSpec = ReturnType<NonNullable<NodeConfig["renderHTML"]>>;
function mediaNode(
  name: string,
  extra: string[],
  render: (a: Record<string, string>) => OutputSpec,
) {
  return Node.create({
    name,
    group: "block",
    atom: true,
    addAttributes: () => fields("src", "name", "mediaId", ...extra),
    renderHTML: ({ node }) => render(node.attrs),
  });
}
export const PenriaImage = mediaNode(
  "image",
  ["alt", "widthPercent", "caption", "width", "height"],
  (a) => [
    "figure",
    { "data-width-percent": a.widthPercent },
    [
      "img",
      {
        src: a.src,
        alt: a.alt ?? a.name ?? "",
        width: a.width,
        height: a.height,
        loading: "lazy",
        decoding: "async",
      },
    ],
    ...(a.caption ? [["figcaption", {}, a.caption] as OutputSpec] : []),
  ],
);
export const PenriaVideo = mediaNode("video", ["widthPercent", "poster", "caption"], (a) => [
  "figure",
  { "data-media": "video", "data-width-percent": a.widthPercent },
  [
    "video",
    { controls: "", playsinline: "", preload: "metadata", poster: a.poster },
    ["source", { src: a.src }],
  ],
  ...(a.caption ? [["figcaption", {}, a.caption] as OutputSpec] : []),
]);
export const PenriaAudio = mediaNode("audio", ["title", "artist", "cover"], (a) => [
  "figure",
  { "data-media": "audio" },
  ["audio", { controls: "", preload: "metadata", src: a.src }],
]);
export const PenriaAttachment = mediaNode("attachment", ["mime", "size"], (a) => [
  "a",
  { "data-media": "attachment", href: a.src, download: "" },
  a.name ?? "Attachment",
]);
export const PenriaDiaryLink = Node.create({
  name: "diaryLink",
  inline: true,
  group: "inline",
  atom: true,
  addAttributes: () => fields("id", "label"),
  renderHTML: ({ node }) => ["span", { "data-diary-link": "unpublished" }, node.attrs.label],
});
export const PenriaCallout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({ variant: { default: "info" }, title: { default: null } }),
  renderHTML: ({ node: { attrs: a } }) =>
    a.title
      ? ["aside", { "data-callout": a.variant }, ["header", {}, a.title], ["div", 0]]
      : ["aside", { "data-callout": a.variant }, 0],
});
export const PenriaDetails = Node.create({
  name: "details",
  group: "block",
  content: "detailsSummary detailsContent",
  defining: true,
  isolating: true,
  addAttributes: () => ({ open: { default: false } }),
  parseHTML: () => [
    {
      tag: "details",
      getAttrs: (el) => ({ open: typeof el !== "string" && el.hasAttribute("open") }),
    },
  ],
  renderHTML: ({ node: { attrs: a } }) => [
    "details",
    a.open ? { "data-details": "", open: "" } : { "data-details": "" },
    0,
  ],
});
export const PenriaDetailsSummary = Node.create({
  name: "detailsSummary",
  content: "inline*",
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: "summary" }],
  renderHTML: () => ["summary", {}, 0],
});
export const PenriaDetailsContent = Node.create({
  name: "detailsContent",
  content: "block+",
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: "div[data-details-content]" }],
  renderHTML: () => ["div", { "data-details-content": "" }, 0],
});
export const PenriaTabs = Node.create({
  name: "tabs",
  group: "block",
  content: "tabPanel+",
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: "div[data-tabs]" }],
  renderHTML: () => ["div", { "data-tabs": "" }, 0],
});
export const PenriaTabPanel = Node.create({
  name: "tabPanel",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes: () => ({ label: { default: "Tab" } }),
  parseHTML: () => [
    {
      tag: "section[data-tab-panel]",
      getAttrs: (el) => ({
        label: (typeof el !== "string" ? el.getAttribute("data-tab-label")?.trim() : "") || "Tab",
      }),
    },
  ],
  renderHTML: ({ node: { attrs: a } }) => [
    "section",
    { "data-tab-panel": "", "data-tab-label": a.label || "Tab" },
    0,
  ],
});
export const PenriaColumns = Node.create({
  name: "columns",
  group: "block",
  content: "column{2,3}",
  defining: true,
  isolating: true,
  addAttributes: () => ({ cols: { default: 2 } }),
  parseHTML: () => [
    {
      tag: "div[data-columns]",
      getAttrs: (el) => {
        const raw = typeof el !== "string" ? Number(el.getAttribute("data-cols")) : 2;
        return { cols: raw === 3 ? 3 : 2 };
      },
    },
  ],
  renderHTML: ({ node: { attrs: a } }) => [
    "div",
    { "data-columns": "", "data-cols": String(a.cols === 3 ? 3 : 2) },
    0,
  ],
});
export const PenriaColumn = Node.create({
  name: "column",
  content: "block+",
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: "div[data-column]" }],
  renderHTML: () => ["div", { "data-column": "" }, 0],
});
export function createPenriaSchemaExtensions() {
  return [
    StarterKit.configure({ document: false, codeBlock: false, horizontalRule: false, link: false }),
    Link.extend({ addAttributes: () => ({ href: { default: null } }) }).configure({
      openOnClick: false,
    }),
    Highlight.configure({ multicolor: true }),
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    PenriaDocument,
    PenriaCodeBlock,
    PenriaHorizontalRule,
    PenriaImage,
    PenriaVideo,
    PenriaAudio,
    PenriaAttachment,
    PenriaDiaryLink,
    PenriaCallout,
    PenriaDetails,
    PenriaDetailsSummary,
    PenriaDetailsContent,
    PenriaTabs,
    PenriaTabPanel,
    PenriaColumns,
    PenriaColumn,
  ];
}
