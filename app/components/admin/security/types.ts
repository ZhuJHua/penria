import type { AdminSecurityOverview, AdminSessionItem } from "#shared/contracts";

export type SessionsState =
  | { status: "loading"; sessions: AdminSessionItem[] }
  | { status: "ready"; sessions: AdminSessionItem[] }
  | { status: "fresh_required"; sessions: AdminSessionItem[] }
  | { status: "error"; sessions: AdminSessionItem[]; message: string };

export type OverviewState =
  | { status: "loading"; data: AdminSecurityOverview | null }
  | { status: "ready"; data: AdminSecurityOverview }
  | { status: "error"; data: AdminSecurityOverview | null; message: string };

export function extractTotpSecret(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}
