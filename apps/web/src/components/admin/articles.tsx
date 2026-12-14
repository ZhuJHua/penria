import {
  BookOpen,
  CalendarX2,
  ExternalLink,
  Heart,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiError,
  type AdminPostSummary,
  type AdminPostsListResponse,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
} from "@/components/admin/api";
import { collectCategoryBranchIds, flattenCategoryTree } from "@/components/admin/format";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import {
  ActionMenu,
  type ActionMenuEntry,
  Button,
  ConfirmDialog,
  FeedbackNote,
  Field,
  FilterTabs,
  Icon,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { formatIsoDate, t, tf } from "@/i18n";
import type { FeedbackTone } from "@/lib/preferences";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

const visibilityLabels = {
  public: "visibilityPublic",
  private: "visibilityPrivate",
  unlisted: "visibilityUnlisted",
} as const;

type StatusFilter = "all" | "published" | "draft" | "scheduled" | "archived";
const VALID_STATUSES = new Set<StatusFilter>([
  "all",
  "published",
  "draft",
  "scheduled",
  "archived",
]);

interface ArticlesSearch {
  status?: StatusFilter;
  q?: string;
  category?: string;
}

function readFilters(): ArticlesSearch {
  const params = new URLSearchParams(window.location.search);
  const status = params.get("status") as StatusFilter;
  return {
    status: VALID_STATUSES.has(status) ? status : "all",
    q: params.get("q") ?? "",
    category: params.get("category") ?? "",
  };
}

function AdminPostsPage() {
  const { locale, toast } = useSite();
  const [searchParams, setSearchParams] = useState(readFilters);
  const statusFilter: StatusFilter = searchParams.status ?? "all";
  const categoryFilter = searchParams.category ?? "";
  const urlQuery = searchParams.q ?? "";

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [data, setData] = useState<AdminPostsListResponse | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [categoryTree, setCategoryTree] = useState<CategoryTreeNode[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "unauthorized">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    kind: "withdraw" | "cancel_schedule" | "delete";
    post: AdminPostSummary;
    nextFocusId: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const newPostLinkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      const next = readFilters();
      setSearchParams(next);
      setSearchInput(next.q ?? "");
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  const updateSearch = useCallback((patch: Partial<ArticlesSearch>) => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(patch)) {
      if (!value.trim() || (key === "status" && value === "all")) url.searchParams.delete(key);
      else url.searchParams.set(key, value);
    }
    history.replaceState(history.state, "", url);
    setSearchParams(readFilters());
  }, []);

  useEffect(() => {
    if (searchInput === urlQuery) return;
    const timer = window.setTimeout(() => {
      updateSearch({ q: searchInput });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput, updateSearch, urlQuery]);

  useEffect(() => {
    let active = true;
    void adminApi
      .getTaxonomy()
      .then((res) => {
        if (!active) return;
        setCategories(res.categories);
        setCategoryTree(res.categoryTree);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const loadPosts = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoadState((prev) => (prev === "ready" ? prev : "loading"));
    try {
      const postsRes = await adminApi.listPosts({ status: statusFilter, q: urlQuery });
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      setData(postsRes);
      setLoadState("ready");
    } catch (error) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
        return;
      }
      setLoadState("error");
    }
  }, [statusFilter, urlQuery]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const categoryOptions = useMemo(() => flattenCategoryTree(categoryTree), [categoryTree]);

  const filteredPosts = useMemo(() => {
    const list = data?.posts ?? [];
    if (!categoryFilter) return list;
    const branch = collectCategoryBranchIds(categories, categoryFilter);
    return list.filter((post) => post.category && branch.has(post.category.id));
  }, [categories, categoryFilter, data?.posts]);

  async function handleTogglePin(post: AdminPostSummary) {
    setBusy(true);
    try {
      await adminApi.savePostDraft(post.id, {
        pinned: !post.pinned,
        expectedVersion: post.version,
        expectedDraftVersion: post.draftVersion,
      });
      toast(t(locale, "saved"), "success");
      await loadPosts();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmAction() {
    if (!confirmState) return;
    const { kind, post } = confirmState;
    setBusy(true);
    try {
      if (kind === "withdraw" || kind === "cancel_schedule") {
        await adminApi.withdrawPost(post.id, {
          expectedVersion: post.version,
          expectedDraftVersion: post.draftVersion,
        });
        toast(t(locale, "editorWithdrawSuccess"), "info");
      } else {
        await adminApi.deletePost(post.id);
        toast(t(locale, "saved"), "success");
      }
      setConfirmState(null);
      await loadPosts();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setConfirmState(null);
        setLoadState("unauthorized");
      } else if (error instanceof AdminApiError && error.status === 409) {
        setConfirmState(null);
        toast(t(locale, "adminArticleChanged"), "error");
        await loadPosts();
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  const counts = data?.counts ?? { all: 0, published: 0, draft: 0, scheduled: 0, archived: 0 };
  const hasActiveFilters =
    statusFilter !== "all" || Boolean(urlQuery.trim()) || Boolean(categoryFilter);

  function postStatusMeta(post: AdminPostSummary): { label: string; tone?: FeedbackTone } {
    if (post.effectiveStatus === "scheduled") {
      return { label: t(locale, "adminStatusScheduled"), tone: "info" };
    }
    if (post.effectiveStatus === "archived") {
      return { label: t(locale, "adminStatusArchived") };
    }
    if (post.effectiveStatus === "published") {
      return post.hasUnpublishedChanges
        ? { label: t(locale, "adminStatusDirty"), tone: "warning" }
        : { label: t(locale, "adminStatusPublished"), tone: "success" };
    }
    return { label: t(locale, "adminStatusDraft") };
  }

  const statusOptions: { value: StatusFilter; label: string }[] = [
    {
      value: "all",
      label: tf(locale, "adminStatusCount", {
        label: t(locale, "adminStatusAll"),
        count: counts.all,
      }),
    },
    {
      value: "published",
      label: tf(locale, "adminStatusCount", {
        label: t(locale, "adminStatusPublished"),
        count: counts.published,
      }),
    },
    {
      value: "draft",
      label: tf(locale, "adminStatusCount", {
        label: t(locale, "adminStatusDraft"),
        count: counts.draft,
      }),
    },
    {
      value: "scheduled",
      label: tf(locale, "adminStatusCount", {
        label: t(locale, "adminStatusScheduled"),
        count: counts.scheduled,
      }),
    },
    ...(counts.archived > 0 || statusFilter === "archived"
      ? [
          {
            value: "archived" as const,
            label: tf(locale, "adminStatusCount", {
              label: t(locale, "adminStatusArchived"),
              count: counts.archived,
            }),
          },
        ]
      : []),
  ];

  const resolveNextFocusTarget = useCallback(() => {
    const nextId = confirmState?.nextFocusId;
    if (nextId) {
      const link = document.querySelector<HTMLElement>(`[data-post-row="${nextId}"] a`);
      if (link) return link;
    }
    return newPostLinkRef.current;
  }, [confirmState?.nextFocusId]);

  return (
    <section aria-labelledby="admin-articles-heading">
      <div className="page-head desk-heading">
        <h1 className="page-title" id="admin-articles-heading">
          {t(locale, "adminArticlesTitle")}
        </h1>
        <a ref={newPostLinkRef} className="button primary" href="/admin/posts/new">
          <Icon icon={Plus} size={15} />
          {t(locale, "adminNewArticle")}
        </a>
      </div>

      {loadState === "unauthorized" ? (
        <SessionExpiredNotice />
      ) : (
        <>
          <div className="desk-controls">
            <FilterTabs<StatusFilter>
              groupId="article-status"
              ariaLabel={t(locale, "adminStatusFilterLabel")}
              bordered={false}
              value={statusFilter}
              onChange={(next) => updateSearch({ status: next })}
              options={statusOptions}
            />

            <Field label={t(locale, "searchArticles")} htmlFor="admin-query">
              <input
                id="admin-query"
                type="search"
                placeholder={t(locale, "adminSearchPlaceholder")}
                value={searchInput}
                onChange={(e) => setSearchInput(e.currentTarget.value)}
              />
            </Field>

            <Field label={t(locale, "adminFilterCategory")} htmlFor="admin-category">
              <select
                id="admin-category"
                value={categoryFilter}
                onChange={(e) => updateSearch({ category: e.currentTarget.value })}
              >
                <option value="">{t(locale, "adminAllCategories")}</option>
                {categoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {loadState === "error" ? (
            <div className="form-stack" style={{ paddingBlock: 20 }}>
              <FeedbackNote tone="error">{t(locale, "loadFailed")}</FeedbackNote>
              <div className="od-cluster">
                <Button onClick={() => void loadPosts()}>
                  <Icon icon={RefreshCw} size={14} />
                  {t(locale, "retry")}
                </Button>
              </div>
            </div>
          ) : (
            <ul className="desk-list" aria-live="polite">
              {loadState === "loading" && !data ? (
                <li className="empty">{t(locale, "loading")}</li>
              ) : counts.all === 0 && !hasActiveFilters ? (
                <li className="empty">{t(locale, "adminArticlesEmptyDesk")}</li>
              ) : filteredPosts.length === 0 ? (
                <li className="empty form-stack">
                  <span>{t(locale, "adminArticlesNoMatches")}</span>
                  {hasActiveFilters ? (
                    <div className="od-cluster">
                      <Button
                        onClick={() => {
                          setSearchInput("");
                          updateSearch({ status: "all", q: "", category: "" });
                        }}
                      >
                        {t(locale, "adminClearFilters")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ) : (
                filteredPosts.map((post, index) => {
                  const status = postStatusMeta(post);
                  const dateStr = formatIsoDate(post.publishedAt ?? post.updatedAt);
                  const nextSurvivingId =
                    filteredPosts[index + 1]?.id ?? filteredPosts[index - 1]?.id ?? null;
                  const metaLine = [
                    dateStr,
                    post.category?.name,
                    post.pinned ? t(locale, "pinnedNote") : null,
                    `/${post.slug}`,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  const menuItems: ActionMenuEntry[] = [
                    {
                      id: "pin",
                      label: t(locale, post.pinned ? "unpin" : "pin"),
                      icon: Pin,
                      disabled: busy,
                      onSelect: () => void handleTogglePin(post),
                    },
                    ...(post.effectiveStatus === "scheduled"
                      ? [
                          {
                            id: "cancel-schedule",
                            label: t(locale, "adminArticleCancelSchedule"),
                            icon: CalendarX2,
                            disabled: busy,
                            onSelect: () =>
                              setConfirmState({
                                kind: "cancel_schedule",
                                post,
                                nextFocusId: nextSurvivingId,
                              }),
                          },
                        ]
                      : post.effectiveStatus === "published"
                        ? [
                            {
                              id: "withdraw",
                              label: t(locale, "editorActionWithdraw"),
                              icon: Undo2,
                              disabled: busy,
                              onSelect: () =>
                                setConfirmState({
                                  kind: "withdraw",
                                  post,
                                  nextFocusId: nextSurvivingId,
                                }),
                            },
                          ]
                        : []),
                    { id: "sep-delete", type: "separator" },
                    {
                      id: "delete",
                      label: t(locale, "delete"),
                      icon: Trash2,
                      tone: "error",
                      disabled: busy,
                      onSelect: () =>
                        setConfirmState({
                          kind: "delete",
                          post,
                          nextFocusId: nextSurvivingId,
                        }),
                    },
                  ];

                  return (
                    <li key={post.id} className="desk-row" data-post-row={post.id}>
                      <div className="od-field">
                        <a
                          className="desk-article desk-title-link"
                          href={`/admin/posts/${encodeURIComponent(post.id)}`}
                        >
                          {post.title.trim() || t(locale, "untitled")}
                        </a>
                        <div className="od-cluster meta">
                          <span>{metaLine}</span>
                          {(post.visibility !== "public" ||
                            post.effectiveStatus === "scheduled" ||
                            post.hasProtectionChanges) && (
                            <SemanticStamp>
                              {post.effectiveStatus === "scheduled" &&
                                t(locale, "scheduledProtection")}{" "}
                              {t(locale, visibilityLabels[post.visibility])}
                            </SemanticStamp>
                          )}
                          {post.passwordProtected && (
                            <SemanticStamp>
                              <Icon icon={Lock} size={13} />
                              {t(locale, "protectedPost")}
                            </SemanticStamp>
                          )}
                          {post.hasProtectionChanges && (
                            <SemanticStamp>
                              {t(locale, "draftProtection")} ·{" "}
                              {t(locale, visibilityLabels[post.draftVisibility])}
                              {post.draftPasswordProtected && (
                                <>
                                  <Icon icon={Lock} size={13} />
                                  {t(locale, "protectedPost")}
                                </>
                              )}
                            </SemanticStamp>
                          )}
                        </div>
                        <div className="article-stats meta">
                          <span className="metric">
                            <Icon icon={BookOpen} size={13} />
                            {tf(locale, "viewsCount", { count: post.viewCount })}
                          </span>
                          <span className="metric">
                            <Icon icon={Heart} size={13} />
                            {tf(locale, "likesCount", { count: post.likeCount })}
                          </span>
                          <span className="metric">
                            <Icon icon={MessageSquare} size={13} />
                            {tf(locale, "commentsCount", { count: post.commentCount })}
                          </span>
                        </div>
                      </div>

                      <div className="status meta od-field">
                        <div className="desk-row-actions">
                          <SemanticStamp tone={status.tone}>{status.label}</SemanticStamp>
                          {post.liveSlug ? (
                            <a
                              className="quiet"
                              href={`/posts/${encodeURIComponent(post.liveSlug)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Icon icon={ExternalLink} size={13} />
                              {t(locale, "adminArticleViewLive")}
                            </a>
                          ) : null}
                          <ActionMenu
                            label={t(locale, "moreActions")}
                            disabled={busy}
                            items={menuItems}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        onConfirm={() => void handleConfirmAction()}
        title={
          confirmState?.kind === "cancel_schedule"
            ? t(locale, "adminArticleCancelSchedule")
            : confirmState?.kind === "withdraw"
              ? t(locale, "editorActionWithdraw")
              : t(locale, "editorActionDelete")
        }
        message={
          confirmState?.kind === "cancel_schedule"
            ? t(locale, "adminArticleCancelScheduleConfirm")
            : confirmState?.kind === "withdraw"
              ? tf(locale, "adminArticleWithdrawConfirm", {
                  title: confirmState.post.title.trim() || t(locale, "untitled"),
                })
              : tf(locale, "editorDeleteConfirm", {
                  title: confirmState?.post.title.trim() || t(locale, "untitled"),
                })
        }
        destructive={confirmState?.kind === "delete"}
        busy={busy}
        returnFocusTo={confirmState?.kind === "delete" ? resolveNextFocusTarget : undefined}
      />
    </section>
  );
}

export default function AdminPostsPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <AdminPostsPage />
    </AdminAppProvider>
  );
}
