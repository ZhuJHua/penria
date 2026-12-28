import { safeReference, slugSchema, taxonomySlugSchema } from "#shared/schema";

export function isValidSlug(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === trimmed.toLowerCase() && slugSchema.safeParse(trimmed).success;
}

export function isValidTaxonomySlug(value: string): boolean {
  return taxonomySlugSchema.safeParse(value).success;
}

export function isSafeLinkUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!safeReference.safeParse(trimmed).success) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}
