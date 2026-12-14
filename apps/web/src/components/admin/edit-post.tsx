import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  AdminApiError,
  type AdminPostDetail,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  type TagRecord,
} from "@/components/admin/api";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import { PostEditorWorkspace } from "@/components/editor/post-editor-workspace";
import { Button, FeedbackNote, Icon, useSite } from "@/components/ui";
import { t } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

function EditPostPage({ id }: { id: string }) {
  const preview = new URLSearchParams(window.location.search).get("preview");
  const { locale } = useSite();

  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "unauthorized" }
    | { status: "not_found" }
    | { status: "error" }
    | {
        status: "ready";
        post: AdminPostDetail;
        categories: CategoryRecord[];
        categoryTree: CategoryTreeNode[];
        tags: TagRecord[];
      }
  >({ status: "loading" });

  const loadPost = useCallback(() => {
    let cancelled = false;
    setState({ status: "loading" });
    Promise.all([adminApi.getPost(id), adminApi.getTaxonomy()])
      .then(([postRes, taxRes]) => {
        if (cancelled) return;
        setState({
          status: "ready",
          post: postRes.post,
          categories: taxRes.categories,
          categoryTree: taxRes.categoryTree,
          tags: taxRes.tags,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof AdminApiError && error.status === 401) {
          setState({ status: "unauthorized" });
        } else if (error instanceof AdminApiError && error.status === 404) {
          setState({ status: "not_found" });
        } else {
          setState({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => loadPost(), [loadPost]);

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

  if (state.status === "error") {
    return (
      <div className="desk form-stack">
        <FeedbackNote tone="error">{t(locale, "loadFailed")}</FeedbackNote>
        <div className="od-cluster">
          <Button onClick={() => void loadPost()}>
            <Icon icon={RefreshCw} size={14} />
            {t(locale, "retry")}
          </Button>
          <a className="button" href="/admin">
            {t(locale, "navArticles")}
          </a>
        </div>
      </div>
    );
  }

  if (state.status === "not_found") {
    return (
      <div className="desk form-stack">
        <h1 className="page-title">{t(locale, "draftNotFound")}</h1>
        <div>
          <a className="button" href="/admin">
            {t(locale, "navArticles")}
          </a>
        </div>
      </div>
    );
  }

  return (
    <PostEditorWorkspace
      key={state.post.id}
      initialPost={state.post}
      categories={state.categories}
      categoryTree={state.categoryTree}
      tags={state.tags}
      initialPreview={preview === "draft" || preview === "published"}
    />
  );
}

export default function EditPostPageIsland({ page, id }: { page: PageData; id: string }) {
  return (
    <AdminAppProvider page={page} variant="editor">
      <EditPostPage id={id} />
    </AdminAppProvider>
  );
}
