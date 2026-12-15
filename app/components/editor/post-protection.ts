import type { AdminPostDetail } from "~/utils/admin-api";

type Protection = Pick<
  AdminPostDetail,
  "visibility" | "passwordProtected" | "draftPasswordProtected"
> & { draftSnapshot: { visibility?: AdminPostDetail["visibility"] } | null };

export function draftProtection(post: Protection) {
  return {
    visibility: post.draftSnapshot?.visibility ?? post.visibility,
    passwordProtected: post.draftPasswordProtected,
  };
}

export function protectionChanged(previous: Protection, latest: Protection) {
  return (
    previous.visibility !== latest.visibility ||
    previous.passwordProtected !== latest.passwordProtected ||
    draftProtection(previous).visibility !== draftProtection(latest).visibility ||
    previous.draftPasswordProtected !== latest.draftPasswordProtected
  );
}
