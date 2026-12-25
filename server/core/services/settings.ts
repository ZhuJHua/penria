import type { PublicSiteSummary as PublicSiteSettings } from "../../../shared/lib/site";
import {
  type CustomFontsSettings,
  type PenriaConfig,
  type SiteSettings,
  siteSettingsSchema,
  type UpdateSiteSettingsInput,
  updateSiteSettingsSchema,
} from "../../../shared/schema";
import { sanitizeFooterHtml } from "../../renderer";
import type { Settings, SettingsRepository } from "../db/repositories/types";
import { NOOP_PUBLIC_READ_CACHE, type PublicReadCache } from "../providers/cache/read-cache";
import { parseSchemaOnce } from "../validation";

export type { PublicSiteSettings };

const LOCKED_CONFIG_KEYS = new Set(["locked", "title", "description", "defaultLocale", "head"]);

function mergeDefinedFields<T extends Record<string, unknown>>(current: T, patch: Partial<T>): T {
  const next = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (next as Record<string, unknown>)[k] = v;
  }
  return next;
}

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
  if (patch.analytics === undefined) {
    if (current.analytics) next.analytics = current.analytics;
  } else if (patch.analytics !== null) {
    const mergedAnalytics = mergeStringRecord(current.analytics, patch.analytics);
    if (mergedAnalytics?.scriptUrl) {
      next.analytics = {
        scriptUrl: mergedAnalytics.scriptUrl,
        ...(mergedAnalytics.websiteId ? { websiteId: mergedAnalytics.websiteId } : {}),
        ...(mergedAnalytics.domains ? { domains: mergedAnalytics.domains } : {}),
      };
    }
  }
  return next;
}

const DEFAULT_SITE_SETTINGS = siteSettingsSchema.parse({});

export class SettingsService {
  private lastRawFooterHtml: string | undefined;
  private lastSanitizedFooterHtml = "";

  constructor(
    private readonly repo: SettingsRepository,
    private readonly configSite: PenriaConfig["site"],
    private readonly readCache: PublicReadCache = NOOP_PUBLIC_READ_CACHE,
  ) {}

  private sanitizeFooter(raw: string): string {
    if (raw === this.lastRawFooterHtml) return this.lastSanitizedFooterHtml;
    const sanitized = sanitizeFooterHtml(raw);
    this.lastRawFooterHtml = raw;
    this.lastSanitizedFooterHtml = sanitized;
    return sanitized;
  }

  resolveFromRaw(stored: Settings): SiteSettings {
    const merged: Record<string, unknown> = this.configSite.locked
      ? { ...stored, ...this.configSite }
      : { ...this.configSite, ...stored };
    const parsed = siteSettingsSchema.safeParse(merged);
    if (parsed.success) {
      return { ...parsed.data, footerHtml: this.sanitizeFooter(parsed.data.footerHtml) };
    }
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
    const resolved = normalized as SiteSettings;
    return { ...resolved, footerHtml: this.sanitizeFooter(resolved.footerHtml) };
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
      codeTheme: all.codeTheme,
      caption: all.caption,
      author: all.author,
      startedAt: all.startedAt,
      footerHtml: all.footerHtml,
      rssFullText: all.rssFullText,
      head: all.head,
      comments: {
        moderation: all.comments.moderation,
        requireEmail: all.comments.requireEmail,
        gravatarEnabled: all.comments.gravatarEnabled,
      },
      fonts: all.fonts,
      motif: all.motif,
    };
  }

  async updateFonts(fonts: CustomFontsSettings): Promise<CustomFontsSettings> {
    await this.repo.setMany({ fonts: fonts as unknown as Settings[string] });
    await this.readCache.invalidate("settings");
    return fonts;
  }

  async update(input: UpdateSiteSettingsInput): Promise<SiteSettings> {
    const patch = parseSchemaOnce(updateSiteSettingsSchema, input);
    let wrote = false;
    const stored = await this.repo.update((raw) => {
      const current = this.resolveFromRaw(raw);
      const toPersist: Settings = {};

      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (this.configSite.locked && LOCKED_CONFIG_KEYS.has(key)) continue;
        if (key === "comments") {
          toPersist.comments = mergeDefinedFields(
            current.comments,
            value as Partial<SiteSettings["comments"]>,
          ) as unknown as Settings[string];
        } else if (key === "motif") {
          toPersist.motif = mergeDefinedFields(
            current.motif,
            value as Partial<SiteSettings["motif"]>,
          ) as unknown as Settings[string];
        } else if (key === "head") {
          toPersist.head = mergeSiteHead(
            current.head,
            value as NonNullable<UpdateSiteSettingsInput["head"]>,
          ) as unknown as Settings[string];
        } else if (key === "footerHtml") {
          toPersist.footerHtml = this.sanitizeFooter(value as string);
        } else {
          toPersist[key] = value as Settings[string];
        }
      }

      wrote = Object.keys(toPersist).length > 0;
      return toPersist;
    });

    if (wrote) {
      await this.readCache.invalidate("settings");
    }
    return this.resolveFromRaw(stored);
  }
}
