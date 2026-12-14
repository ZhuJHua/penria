import type { ReactNode } from "react";
import { AdminShell } from "@/components/shell/admin-shell";
import { AuthShell } from "@/components/shell/auth-shell";
import { ToastViewport } from "@/components/ui/toast";
import { authClient } from "@/lib/auth-client";
import { SitePreferencesProvider } from "@/lib/preferences";
import type { PageData } from "@/lib/site";

interface Props {
  page: PageData;
  variant: "admin" | "editor" | "setup" | "auth";
  children: ReactNode;
}

async function signOut() {
  await authClient.signOut({
    fetchOptions: { onSuccess: () => window.location.replace("/admin/login") },
  });
}

export function AdminAppProvider({ page, variant, children }: Props) {
  return (
    <SitePreferencesProvider
      initialLocale={page.locale}
      initialTheme={page.theme}
      site={page.site}
      setupRequired={page.setupRequired}
    >
      {variant === "admin" || variant === "editor" ? (
        <AdminShell onSignOut={signOut} uncontained={variant === "editor"}>
          {children}
        </AdminShell>
      ) : (
        <AuthShell variant={variant}>{children}</AuthShell>
      )}
      <ToastViewport />
    </SitePreferencesProvider>
  );
}
