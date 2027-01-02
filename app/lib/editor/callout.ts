import { CALLOUT_VARIANTS, type CalloutVariant } from "#shared/editor/tiptap";

export const CALLOUT_LABELS: Record<CalloutVariant, string> = {
  info: "NOTE",
  tip: "TIP",
  warning: "WARNING",
  danger: "DANGER",
};

export function normalizeCalloutVariant(raw: string | null | undefined): CalloutVariant {
  const lower = (raw ?? "").trim().toLowerCase();
  return CALLOUT_VARIANTS.find((variant) => variant === lower) ?? "info";
}
