import { AdminApiError } from "~/utils/admin-api";
import { authClient } from "~/utils/auth-client";

export function useAdminSession() {
  const sessionExpired = useState<boolean>("penria:admin:sessionExpired", () => false);

  function markSessionExpired() {
    sessionExpired.value = true;
  }

  function clearSessionExpired() {
    sessionExpired.value = false;
  }

  function handleUnauthorized(err: unknown): boolean {
    if (err instanceof AdminApiError && err.status === 401) {
      sessionExpired.value = true;
      return true;
    }
    return false;
  }

  async function signOut() {
    await authClient.signOut({
      fetchOptions: {
        onSuccess: () => {
          if (typeof window !== "undefined") {
            window.location.replace("/admin/login");
          }
        },
      },
    });
  }

  return {
    sessionExpired,
    markSessionExpired,
    clearSessionExpired,
    handleUnauthorized,
    signOut,
  };
}
