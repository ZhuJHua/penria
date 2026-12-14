import { sanitizeFooterHtml } from "@penria/editor/renderer";
import {
  type CustomFontsSettings,
  type PenriaConfig,
  type SiteSettings,
  siteSettingsSchema,
  type UpdateSiteSettingsInput,
  updateSiteSettingsSchema,
} from "@penria/schema";
import type { Settings, SettingsRepository } from "../db/repositories/types";
import { NOOP_PUBLIC_READ_CACHE, type PublicReadCache } from "../providers/cache/read-cache";

export interface PublicSiteSettings {
  title: string;
  description: string;
  defaultLocale: SiteSettings["defaultLocale"];
  defaultTheme: SiteSettings["defaultTheme"];
  captionMode: SiteSettings["captionMode"];
  captionLines: string;
  captionCategory: SiteSettings["captionCategory"];
  captionFallback: string;
  author: string;
  startedAt: string;
  about: string;
  footerHtml: string;
  rssFullText: boolean;
  head: SiteSettings["head"];
  comments: {
    moderation: SiteSettings["comments"]["moderation"];
    requireEmail: boolean;
    gravatarEnabled: boolean;
  };
  fonts: CustomFontsSettings;
}

const LOCKED_CONFIG_KEYS = new Set(["locked", "title", "description", "defaultLocale", "head"]);

function mergeStringRecord<K extends string>(
  current: Partial<Record<K, string>> | undefined,
  patch: Partial<Record<K, string | null>> | null | undefined,
): Partial<Record<K, string>> | undefined {
  if (patch === undefined) return current;
  if (patch === null) return undefined;
  const merged: Partial<Record<K, string>> = { ...current };
  for (const [k, v] of Object.entries(patch) as [K, string | null | undefined][]) {
    if (v === undefined) continue;
    if (v === null || v === "") delete merged[k];
    else merged[k] = v;
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeSiteHead(
  current: SiteSettings["head"],
  patch: NonNullable<UpdateSiteSettingsInput["head"]>,
): SiteSettings["head"] {
  const next: SiteSettings["head"] = {};
  const favicon =
    patch.favicon === undefined
      ? current.favicon
      : patch.favicon === null || patch.favicon === ""
        ? undefined
        : patch.favicon;
  if (favicon !== undefined) next.favicon = favicon;
  const meta = mergeStringRecord(current.meta, patch.meta);
  if (meta) next.meta = meta;
  const verification = mergeStringRecord(current.verification, patch.verification);
  if (verification) next.verification = verification;
  return next;
}

const DEFAULT_SITE_SETTINGS = siteSettingsSchema.parse({});

export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly configSite: PenriaConfig["site"],
    private readonly readCache: PublicReadCache = NOOP_PUBLIC_READ_CACHE,
  ) {}

  resolveFromRaw(stored: Settings): SiteSettings {
    const merged: Record<string, unknown> = this.configSite.locked
      ? { ...stored, ...this.configSite }
      : { ...this.configSite, ...stored };
    const parsed = siteSettingsSchema.safeParse(merged);
    if (parsed.success) return parsed.data;
    // Normalize each field individually against its schema so one legacy/oversized value
    // never throws and takes SSR offline.
    const normalized: Record<string, unknown> = { ...DEFAULT_SITE_SETTINGS };
    for (const [key, fieldSchema] of Object.entries(siteSettingsSchema.shape)) {
      const candidate = fieldSchema.safeParse(merged[key]);
      if (candidate.success) {
        normalized[key] = candidate.data;
      } else {
        const fallback = fieldSchema.safeParse((this.configSite as Record<string, unknown>)[key]);
        if (fallback.success) normalized[key] = fallback.data;
      }
    }
    return normalized as SiteSettings;
  }

  async getFresh(): Promise<SiteSettings> {
    return this.resolveFromRaw(await this.repo.getAll());
  }

  async get(): Promise<SiteSettings> {
    return this.readCache.getOrLoad("settings", "all", () => this.getFresh());
  }

  async getPublic(): Promise<PublicSiteSettings> {
    const all = await this.get();
    return {
      title: all.title,
      description: all.description,
      defaultLocale: all.defaultLocale,
      defaultTheme: all.defaultTheme,
      captionMode: all.captionMode,
      captionLines: all.captionLines,
      captionCategory: all.captionCategory,
      captionFallback: all.captionFallback,
      author: all.author,
      startedAt: all.startedAt,
      about: all.about,
      footerHtml: sanitizeFooterHtml(all.footerHtml),
      rssFullText: all.rssFullText,
      head: all.head,
      comments: {
        moderation: all.comments.moderation,
        requireEmail: all.comments.requireEmail,
        gravatarEnabled: all.comments.gravatarEnabled,
      },
      fonts: all.fonts,
    };
  }

  async updateFonts(fonts: CustomFontsSettings): Promise<CustomFontsSettings> {
    await this.repo.setMany({ fonts: fonts as unknown as Settings[string] });
    await this.readCache.invalidate("settings");
    return fonts;
  }

  async update(input: UpdateSiteSettingsInput): Promise<SiteSettings> {
    const patch = updateSiteSettingsSchema.parse(input);
    const current = await this.getFresh();
    const toPersist: Settings = {};

    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (this.configSite.locked && LOCKED_CONFIG_KEYS.has(key)) continue;
      if (key === "comments") {
        const nextComments: SiteSettings["comments"] = { ...current.comments };
        for (const [k, v] of Object.entries(value as Partial<SiteSettings["comments"]>)) {
          if (v !== undefined) (nextComments as Record<string, unknown>)[k] = v;
        }
        toPersist.comments = nextComments as unknown as Settings[string];
      } else if (key === "head") {
        toPersist.head = mergeSiteHead(
          current.head,
          value as NonNullable<UpdateSiteSettingsInput["head"]>,
        ) as unknown as Settings[string];
      } else {
        toPersist[key] = value as Settings[string];
      }
    }

    if (Object.keys(toPersist).length > 0) {
      await this.repo.setMany(toPersist);
      await this.readCache.invalidate("settings");
    }
    return this.getFresh();
  }
}
