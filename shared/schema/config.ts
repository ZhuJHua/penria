import { z } from "./zod";

const http = z.httpUrl();
const https = z.url({ protocol: /^https$/ });
export const redisUrlSchema = z.url({ protocol: /^rediss?$/, hostname: /.+/ });
const serviceHttp = z.url({ protocol: /^https?$/ });
export const meilisearchUrlSchema = serviceHttp.refine(
  (raw) => /^https?:\/\/[^/?#@\\]+(?:\/[^?#]*)?$/i.test(raw) && !/[\s\\]/.test(raw),
  "Meilisearch URL must not contain credentials, query parameters, or fragments",
);
const key = z.string().min(1);
export const siteAnalyticsSchema = z.strictObject({
  scriptUrl: https,
  websiteId: z.string().trim().min(1).max(200).optional(),
  domains: z.string().trim().min(1).max(500).optional(),
});
export type SiteAnalytics = z.infer<typeof siteAnalyticsSchema>;
export const siteHeadSchema = z.strictObject({
  favicon: z.union([http, z.string().regex(/^\/(?!\/)[^\\\s]*$/)]).optional(),
  meta: z
    .strictObject({
      description: z.string().optional(),
      keywords: z.string().optional(),
      author: z.string().optional(),
    })
    .optional(),
  verification: z
    .strictObject({ google: key.optional(), bing: key.optional(), baidu: key.optional() })
    .optional(),
  analytics: siteAnalyticsSchema.optional(),
});
const head = siteHeadSchema;

export const clientIpHeaderSchema = z.enum(["x-forwarded-for", "cf-connecting-ip", "x-real-ip"]);
export type ClientIpHeader = z.infer<typeof clientIpHeaderSchema>;

export const sslModeSchema = z.enum(["disable", "prefer", "require", "verify-ca", "verify-full"]);
export type SslMode = z.infer<typeof sslModeSchema>;

export const penriaConfigSchema = z.strictObject({
  server: z
    .strictObject({
      host: key.default("0.0.0.0"),
      port: z.int().min(1).max(65535).default(3000),
      baseUrl: z.url({ protocol: /^https?$/ }).default("http://localhost:3000"),
      trustProxy: z.boolean().default(false),
      clientIpHeader: clientIpHeaderSchema.default("x-forwarded-for"),
    })
    .prefault({}),
  database: z
    .strictObject({
      driver: z.enum(["sqlite", "postgres"]).default("sqlite"),
      url: key.optional(),
      migrationUrl: key.optional(),
      sslMode: sslModeSchema.optional(),
    })
    .prefault({}),
  cache: z
    .strictObject({
      driver: z.enum(["memory", "redis"]).default("memory"),
      url: redisUrlSchema.optional(),
      keyPrefix: key.optional(),
    })
    .prefault({}),
  search: z
    .strictObject({
      driver: z.enum(["minisearch", "meilisearch"]).default("minisearch"),
      url: meilisearchUrlSchema.optional(),
      apiKey: key.optional(),
      indexName: key.default("penria_posts"),
    })
    .prefault({}),
  storage: z
    .strictObject({
      driver: z.enum(["local"]).default("local"),
      maxUploadSizeMb: z.int().positive().default(25),
      maxImagePixels: z.int().positive().default(40_000_000),
    })
    .prefault({}),
  auth: z
    .strictObject({
      secret: key.optional(),
      turnstile: z.strictObject({ siteKey: key, secretKey: key }).optional(),
    })
    .prefault({}),
  site: z
    .strictObject({
      locked: z.boolean().default(false),
      title: key.default("Penria"),
      description: z.string().default(""),
      defaultLocale: z.enum(["zh-CN", "en"]).default("zh-CN"),
      head: head.prefault({}),
    })
    .prefault({}),
});
export type PenriaConfig = z.infer<typeof penriaConfigSchema>;
export const defaultPenriaConfig = penriaConfigSchema.parse({});
export const generateConfigJsonSchema = () => z.toJSONSchema(penriaConfigSchema, { io: "input" });

export const commentModerationPolicySchema = z.enum(["first-time", "all", "none"]);
export type CommentModerationPolicy = z.infer<typeof commentModerationPolicySchema>;

export const commentSettingsBaseSchema = z.strictObject({
  moderation: commentModerationPolicySchema,
  requireEmail: z.boolean(),
  gravatarEnabled: z.boolean(),
  blockedWords: z.array(z.string().trim().min(1).max(100)).max(500),
  blockedIpHashes: z.array(z.string().min(1).max(128)).max(1000),
  maxLinks: z.int().min(0).max(50),
});

export const commentSettingsSchema = z.strictObject({
  moderation: commentModerationPolicySchema.default("first-time"),
  requireEmail: z.boolean().default(false),
  gravatarEnabled: z.boolean().default(false),
  blockedWords: z.array(z.string().trim().min(1).max(100)).max(500).default([]),
  blockedIpHashes: z.array(z.string().min(1).max(128)).max(1000).default([]),
  maxLinks: z.int().min(0).max(50).default(2),
});
export type CommentSettings = z.infer<typeof commentSettingsSchema>;

export const slugStrategySchema = z.enum(["short-id", "sequence"]);
export type SlugStrategy = z.infer<typeof slugStrategySchema>;

export const codeThemeSchema = z.enum(["vitesse", "github", "catppuccin", "one", "monochrome"]);
export type CodeTheme = z.infer<typeof codeThemeSchema>;

const clearableFavicon = z
  .union([http, z.string().regex(/^\/(?!\/)[^\\\s]*$/), z.literal(""), z.null()])
  .optional();
const clearableHttps = z.union([https, z.literal(""), z.null()]).optional();
const clearableKey = z.union([key, z.literal(""), z.null()]).optional();
const clearableText = z.string().nullable().optional();

export const updateSiteHeadSchema = z.strictObject({
  favicon: clearableFavicon,
  meta: z
    .strictObject({
      description: clearableText,
      keywords: clearableText,
      author: clearableText,
    })
    .nullable()
    .optional(),
  verification: z
    .strictObject({
      google: clearableKey,
      bing: clearableKey,
      baidu: clearableKey,
    })
    .nullable()
    .optional(),
  analytics: z
    .strictObject({
      scriptUrl: clearableHttps,
      websiteId: clearableKey,
      domains: clearableKey,
    })
    .nullable()
    .optional(),
});

export const fontSlotSchema = z.enum(["reading", "ui"]);
export type FontSlot = z.infer<typeof fontSlotSchema>;

export const fontWeightMapSchema = z.strictObject({
  light: z.int().min(1).max(1000),
  regular: z.int().min(1).max(1000),
  medium: z.int().min(1).max(1000),
  semibold: z.int().min(1).max(1000),
  bold: z.int().min(1).max(1000),
});
export type FontWeightMap = z.infer<typeof fontWeightMapSchema>;

export const fontNamedInstanceSchema = z.strictObject({
  name: z.string(),
  weight: z.int().min(1).max(1000),
});
export type FontNamedInstance = z.infer<typeof fontNamedInstanceSchema>;

const CSS_FORBIDDEN_FONT_FAMILY_CHARS = /[{};:()<>@\\\r\n\f\0]|\/\*|\*\//;
const CSS_FORBIDDEN_FONT_KEYWORDS = new Set([
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "default",
  "none",
  "normal",
]);

export function parseCustomFontFamilyList(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200 || CSS_FORBIDDEN_FONT_FAMILY_CHARS.test(trimmed)) {
    return null;
  }
  const families: string[] = [];
  for (const part of trimmed.split(/[,，]/)) {
    let token = part.trim();
    if (!token) continue;
    if (
      (token.startsWith('"') && token.endsWith('"') && token.length >= 2) ||
      (token.startsWith("'") && token.endsWith("'") && token.length >= 2)
    ) {
      token = token.slice(1, -1).trim();
    }
    if (
      !token ||
      token.length > 100 ||
      /["']/.test(token) ||
      CSS_FORBIDDEN_FONT_KEYWORDS.has(token.toLowerCase())
    ) {
      return null;
    }
    families.push(token);
  }
  if (families.length === 0 || families.length > 12) return null;
  return families;
}

export function normalizeManualFontFamily(raw: string): string | null {
  const list = parseCustomFontFamilyList(raw);
  return list ? list.join(", ") : null;
}

const manualFontFamilySchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => parseCustomFontFamilyList(value) !== null, {
    message: "Invalid CSS font-family name or list",
  })
  .transform((value) => normalizeManualFontFamily(value)!);

export const uploadedFontSlotConfigSchema = z.strictObject({
  source: z.literal("upload").default("upload"),
  bundleId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  cssUrl: z.string().regex(/^\/api\/fonts\/[A-Za-z0-9_-]{8,64}\/result\.css$/),
  fontFamily: z.string().min(1).max(120),
  originalName: z.string().min(1).max(200),
  familyName: z.string().max(200).default(""),
  format: z.enum(["ttf", "otf", "woff2"]),
  isVariable: z.boolean(),
  weightRange: z.tuple([z.int().min(1).max(1000), z.int().min(1).max(1000)]).nullable(),
  defaultWeight: z.int().min(1).max(1000).nullable(),
  defaultWeights: fontWeightMapSchema.nullable(),
  weights: fontWeightMapSchema.nullable(),
  instances: z.array(fontNamedInstanceSchema).max(64).default([]),
  chunkCount: z.int().positive(),
  totalBytes: z.int().positive(),
  avgChunkBytes: z.int().positive(),
  uploadedAt: z.iso.datetime({ offset: true }),
});
export type UploadedFontSlotConfig = z.infer<typeof uploadedFontSlotConfigSchema>;

export const manualFontSlotConfigSchema = z.strictObject({
  source: z.literal("manual"),
  fontFamily: manualFontFamilySchema,
  updatedAt: z.iso.datetime({ offset: true }),
});
export type ManualFontSlotConfig = z.infer<typeof manualFontSlotConfigSchema>;

export const customFontSlotConfigSchema = z.union([
  uploadedFontSlotConfigSchema,
  manualFontSlotConfigSchema,
]);
export type CustomFontSlotConfig = z.infer<typeof customFontSlotConfigSchema>;

export const customFontsSettingsSchema = z.strictObject({
  reading: customFontSlotConfigSchema.nullable().default(null),
  ui: customFontSlotConfigSchema.nullable().default(null),
});
export type CustomFontsSettings = z.infer<typeof customFontsSettingsSchema>;

export const setManualFontSchema = z.strictObject({
  fontFamily: manualFontFamilySchema,
  applyToBoth: z.boolean().optional(),
});
export type SetManualFontInput = z.infer<typeof setManualFontSchema>;

export const reuseFontSchema = z.strictObject({
  sourceSlot: fontSlotSchema,
  expectedBundleId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});
export type ReuseFontInput = z.infer<typeof reuseFontSchema>;

export const MOTIF_IDS = ["christmas", "spring-festival", "dragon-boat", "mid-autumn"] as const;
export const motifIdSchema = z.enum(MOTIF_IDS);
export type MotifId = z.infer<typeof motifIdSchema>;

export const MOTIF_MODES = ["auto", "manual", "off"] as const;
export const motifModeSchema = z.enum(MOTIF_MODES);
export type MotifMode = z.infer<typeof motifModeSchema>;

export const MOTIF_DENSITIES = ["subtle", "balanced", "festive"] as const;
export const motifDensitySchema = z.enum(MOTIF_DENSITIES);
export type MotifDensity = z.infer<typeof motifDensitySchema>;

export const siteMotifSettingsBaseSchema = z.strictObject({
  mode: motifModeSchema,
  motif: motifIdSchema,
  density: motifDensitySchema,
  greeting: z.string().trim().max(80),
  expiresAt: z.union([z.literal(""), z.iso.date()]),
});

export const siteMotifSettingsSchema = z.strictObject({
  mode: motifModeSchema.default("auto"),
  motif: motifIdSchema.default("christmas"),
  density: motifDensitySchema.default("balanced"),
  greeting: z.string().trim().max(80).default(""),
  expiresAt: z.union([z.literal(""), z.iso.date()]).default(""),
});
export type SiteMotifSettings = z.infer<typeof siteMotifSettingsSchema>;

export const updateSiteMotifSettingsSchema = siteMotifSettingsBaseSchema.partial();
export type UpdateSiteMotifSettingsInput = z.infer<typeof updateSiteMotifSettingsSchema>;

// Read schema strips retired top-level DB keys (e.g. legacy captionMode/captionLines) in one pass;
// write validation stays strict in updateSiteSettingsSchema.
export const siteSettingsSchema = z.object({
  locked: z.boolean().default(false),
  title: z.string().trim().min(1).default("Penria"),
  description: z.string().default(""),
  defaultLocale: z.enum(["zh-CN", "en"]).default("zh-CN"),
  defaultTheme: z.enum(["system", "light", "dark"]).default("system"),
  codeTheme: codeThemeSchema.default("vitesse"),
  slugStrategy: slugStrategySchema.default("short-id"),
  caption: z.string().max(300).default(""),
  author: z.string().max(100).default(""),
  startedAt: z.union([z.literal(""), z.iso.date()]).default(""),
  footerHtml: z.string().max(8000).default(""),
  rssFullText: z.boolean().default(false),
  head: siteHeadSchema.prefault({}),
  comments: commentSettingsSchema.prefault({}),
  fonts: customFontsSettingsSchema.prefault({}),
  motif: siteMotifSettingsSchema.prefault({}),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export const updateSiteSettingsSchema = z.strictObject({
  title: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(300).optional(),
  defaultLocale: z.enum(["zh-CN", "en"]).optional(),
  defaultTheme: z.enum(["system", "light", "dark"]).optional(),
  codeTheme: codeThemeSchema.optional(),
  slugStrategy: slugStrategySchema.optional(),
  caption: z.string().max(300).optional(),
  author: z.string().max(100).optional(),
  startedAt: z.union([z.literal(""), z.iso.date()]).optional(),
  footerHtml: z.string().max(4000).optional(),
  rssFullText: z.boolean().optional(),
  head: updateSiteHeadSchema.optional(),
  comments: commentSettingsBaseSchema.partial().optional(),
  motif: updateSiteMotifSettingsSchema.optional(),
});
export type UpdateSiteSettingsInput = z.infer<typeof updateSiteSettingsSchema>;
