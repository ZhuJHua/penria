import { useEffect, useState } from "react";
import {
  AdminApiError,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  type TagRecord,
} from "@/components/admin/api";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import { PostEditorWorkspace } from "@/components/editor/post-editor-workspace";
import { useSite } from "@/components/ui";
import { t } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

function NewPostEditorPage() {
  const { locale } = useSite();
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "unauthorized" }
    | {
        status: "ready";
        categories: CategoryRecord[];
        categoryTree: CategoryTreeNode[];
        tags: TagRecord[];
      }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getTaxonomy()
      .then((res) => {
        if (!cancelled) {
          setState({
            status: "ready",
            categories: res.categories,
            categoryTree: res.categoryTree,
            tags: res.tags,
          });
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof AdminApiError && error.status === 401) {
          setState({ status: "unauthorized" });
        } else {
          setState({ status: "ready", categories: [], categoryTree: [], tags: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <div className="desk">
        <p className="empty">{t(locale, "loading")}</p>
      </div>
    );
  }

  if (state.status === "unauthorized") {
    return (
      <div className="desk">
        <SessionExpiredNotice />
      </div>
    );
  }

  return (
    <PostEditorWorkspace
      initialPost={null}
      categories={state.categories}
      categoryTree={state.categoryTree}
      tags={state.tags}
    />
  );
}

export default function NewPostEditorPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="editor">
      <NewPostEditorPage />
    </AdminAppProvider>
  );
}
