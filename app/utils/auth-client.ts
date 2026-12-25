import { passkeyClient } from "@better-auth/passkey/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/vue";

export const authClient = createAuthClient({
  plugins: [twoFactorClient(), passkeyClient()],
});

export async function signOutAdmin(): Promise<void> {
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
