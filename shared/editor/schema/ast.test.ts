import { describe, expect, it } from "vitest";
import { type TiptapDoc, type TiptapNode, validateTiptapDoc } from "../../schema";
import { extractReferencedMediaIds, pruneMissingMediaFromDoc } from "./ast";

const BASE_ORIGIN = "https://blog.example.com";

function docOf(...content: TiptapNode[]): TiptapDoc {
  return { type: "doc", attrs: { v: 3 }, content };
}

describe("pruneMissingMediaFromDoc", () => {
  it("drops unavailable local image/video/audio/attachment blocks while keeping ready and external media", () => {
    const doc = docOf(
      { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
      { type: "image", attrs: { src: "/api/media/m-ready", mediaId: "m-ready", alt: "ok" } },
      { type: "image", attrs: { src: "/api/media/m-gone", mediaId: "m-gone", alt: "missing" } },
      { type: "image", attrs: { src: "https://cdn.example.net/pic.png", alt: "external" } },
      {
        type: "video",
        attrs: { src: `${BASE_ORIGIN}/api/media/v-gone`, caption: "gone video" },
      },
      {
        type: "audio",
        attrs: { src: "../api/media/a-gone", title: "gone audio" },
      },
      {
        type: "attachment",
        attrs: { src: "https://cdn.example.net/file.pdf", mediaId: "att-gone", name: "file.pdf" },
      },
      {
        type: "attachment",
        attrs: { src: "https://cdn.example.net/public.pdf", name: "public.pdf" },
      },
    );

    const originalSnapshot = structuredClone(doc);
    const result = pruneMissingMediaFromDoc(doc, new Set(["m-ready"]), BASE_ORIGIN);

    expect(doc).toEqual(originalSnapshot);
    expect(result.droppedCount).toBe(4);
    expect(result.doc.content).toHaveLength(4);
    expect(result.doc.content.map((n) => n.type)).toEqual([
      "paragraph",
      "image",
      "image",
      "attachment",
    ]);
    expect(extractReferencedMediaIds(result.doc, BASE_ORIGIN)).toEqual(new Set(["m-ready"]));
    expect(validateTiptapDoc(result.doc).success).toBe(true);
  });

  it("clears unavailable local video poster and audio cover to null while keeping external ones", () => {
    const doc = docOf(
      {
        type: "video",
        attrs: {
          src: "https://cdn.example.net/clip.mp4",
          poster: `${BASE_ORIGIN}/api/media/poster-gone`,
          caption: "external video",
        },
      },
      {
        type: "video",
        attrs: {
          src: "/api/media/v-ready",
          mediaId: "v-ready",
          poster: "/api/media/poster-ready",
        },
      },
      {
        type: "audio",
        attrs: {
          src: "https://cdn.example.net/song.mp3",
          cover: "/api/media/cover-gone",
          title: "Track",
        },
      },
      {
        type: "audio",
        attrs: {
          src: "https://cdn.example.net/song2.mp3",
          cover: "https://cdn.example.net/cover.jpg",
          title: "Track 2",
        },
      },
    );

    const result = pruneMissingMediaFromDoc(doc, new Set(["v-ready", "poster-ready"]), BASE_ORIGIN);
    expect(result.droppedCount).toBe(2);
    expect(result.doc.content).toHaveLength(4);
    expect(result.doc.content[0]).toMatchObject({
      type: "video",
      attrs: { src: "https://cdn.example.net/clip.mp4", poster: null },
    });
    expect(result.doc.content[1]).toMatchObject({
      type: "video",
      attrs: { src: "/api/media/v-ready", poster: "/api/media/poster-ready" },
    });
    expect(result.doc.content[2]).toMatchObject({
      type: "audio",
      attrs: { src: "https://cdn.example.net/song.mp3", cover: null },
    });
    expect(result.doc.content[3]).toMatchObject({
      type: "audio",
      attrs: { cover: "https://cdn.example.net/cover.jpg" },
    });
    expect(extractReferencedMediaIds(result.doc, BASE_ORIGIN)).toEqual(
      new Set(["v-ready", "poster-ready"]),
    );
    expect(validateTiptapDoc(result.doc).success).toBe(true);
  });

  it("strips broken local media link marks while preserving text, sibling marks, and ready/external links", () => {
    const doc = docOf({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "broken-only",
          marks: [{ type: "link", attrs: { href: "/api/media/m-gone" } }],
        },
        {
          type: "text",
          text: "broken-bold",
          marks: [
            { type: "bold" },
            { type: "link", attrs: { href: `${BASE_ORIGIN}/api/media/m-gone` } },
          ],
        },
        {
          type: "text",
          text: "ready-link",
          marks: [{ type: "link", attrs: { href: "/api/media/m-ready" } }],
        },
        {
          type: "text",
          text: "ext-link",
          marks: [{ type: "link", attrs: { href: "https://other.example.com/api/media/m-gone" } }],
        },
      ],
    });

    const result = pruneMissingMediaFromDoc(doc, new Set(["m-ready"]), BASE_ORIGIN);
    expect(result.droppedCount).toBe(2);
    const para = result.doc.content[0]!;
    expect(para.content).toEqual([
      { type: "text", text: "broken-only" },
      { type: "text", text: "broken-bold", marks: [{ type: "bold" }] },
      {
        type: "text",
        text: "ready-link",
        marks: [{ type: "link", attrs: { href: "/api/media/m-ready" } }],
      },
      {
        type: "text",
        text: "ext-link",
        marks: [{ type: "link", attrs: { href: "https://other.example.com/api/media/m-gone" } }],
      },
    ]);
    expect(validateTiptapDoc(result.doc).success).toBe(true);
  });

  it("inserts an empty paragraph whenever pruning empties any required block container", () => {
    const goneImage: TiptapNode = {
      type: "image",
      attrs: { src: "/api/media/m-gone", mediaId: "m-gone" },
    };

    // 1. Doc emptied completely
    const emptiedDoc = pruneMissingMediaFromDoc(docOf(goneImage), new Set());
    expect(emptiedDoc.droppedCount).toBe(1);
    expect(emptiedDoc.doc).toEqual(docOf({ type: "paragraph" }));
    expect(validateTiptapDoc(emptiedDoc.doc).success).toBe(true);

    // 2. Every nested required block container emptied by pruning
    const nested = docOf(
      { type: "blockquote", content: [goneImage] },
      { type: "callout", attrs: { variant: "info" }, content: [goneImage] },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", attrs: {}, content: [goneImage] },
              { type: "tableCell", attrs: {}, content: [goneImage] },
            ],
          },
        ],
      },
      {
        type: "details",
        attrs: { open: true },
        content: [
          { type: "detailsSummary", content: [{ type: "text", text: "More" }] },
          { type: "detailsContent", content: [goneImage] },
        ],
      },
      {
        type: "tabs",
        content: [{ type: "tabPanel", attrs: { label: "Tab 1" }, content: [goneImage] }],
      },
      {
        type: "columns",
        attrs: { cols: 2 },
        content: [
          { type: "column", content: [goneImage] },
          {
            type: "column",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Keep" }] }],
          },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }, goneImage],
          },
        ],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Task" }] }, goneImage],
          },
        ],
      },
    );

    const prunedNested = pruneMissingMediaFromDoc(nested, new Set());
    expect(prunedNested.droppedCount).toBe(9);
    expect(validateTiptapDoc(prunedNested.doc).success).toBe(true);
    expect(prunedNested.doc.content[0]).toEqual({
      type: "blockquote",
      content: [{ type: "paragraph" }],
    });
    expect(prunedNested.doc.content[1]).toEqual({
      type: "callout",
      attrs: { variant: "info" },
      content: [{ type: "paragraph" }],
    });

    // 3. Even if listItem/taskItem has only a media child, pruning inserts paragraph so validation passes
    const bareLists = docOf(
      { type: "bulletList", content: [{ type: "listItem", content: [goneImage] }] },
      {
        type: "taskList",
        content: [{ type: "taskItem", attrs: { checked: true }, content: [goneImage] }],
      },
    );
    const prunedLists = pruneMissingMediaFromDoc(bareLists, new Set());
    expect(prunedLists.droppedCount).toBe(2);
    expect(validateTiptapDoc(prunedLists.doc).success).toBe(true);
  });
});
