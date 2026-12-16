import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach } from "vitest";
import type { TiptapDoc } from "../../../shared/schema";
import { bootstrapPenria } from "../index";

export const credentials = {
  name: "Editor",
  email: "owner@example.com",
  password: "a private passphrase",
};

export const headless = {
  PENRIA_ADMIN_EMAIL: credentials.email,
  PENRIA_ADMIN_PASSWORD: credentials.password,
};

export function makeDoc(paragraphs: string[], extra: TiptapDoc["content"] = []): TiptapDoc {
  return {
    type: "doc",
    attrs: { v: 3 },
    content: [
      ...paragraphs.map((text) => ({
        type: "paragraph" as const,
        content: [{ type: "text" as const, text }],
      })),
      ...extra,
    ],
  };
}

export function makePng(background: string, width = 8, height = 8) {
  return sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();
}

export const publishedInput = {
  title: "Chronicle",
  slug: "chronicle",
  excerpt: "Secret excerpt",
  contentJson: makeDoc(["secret manuscript"]),
  status: "published" as const,
  allowComments: true,
  pinned: false,
};

export function useServiceHarness(prefix = "penria-services-") {
  let dataDir = "";
  const instances: Awaited<ReturnType<typeof bootstrapPenria>>[] = [];

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), prefix));
  });

  afterEach(async () => {
    try {
      for (const app of instances.splice(0)) await app.shutdown();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  return {
    getDataDir: () => dataDir,
    async start(
      env: NodeJS.ProcessEnv = headless,
      options: Parameters<typeof bootstrapPenria>[0] = {},
    ) {
      const app = await bootstrapPenria({ dataDir, env, ...options });
      instances.push(app);
      return app;
    },
  };
}
