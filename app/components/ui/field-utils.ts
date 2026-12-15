export const ICON_STROKE_WIDTH = 1.65;

export function getFieldDescribedBy(
  id: string | undefined,
  opts: { hint?: boolean; error?: boolean; extra?: string },
): string | undefined {
  const parts: string[] = [];
  if (id && opts.hint) parts.push(`${id}-hint`);
  if (id && opts.error) parts.push(`${id}-error`);
  if (opts.extra?.trim()) parts.push(opts.extra.trim());
  return parts.length > 0 ? parts.join(" ") : undefined;
}
