import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AdminApiError,
  adminApi,
  type CategoryRecord,
  type CategoryTreeNode,
  type TagRecord,
} from "@/components/admin/api";
import {
  collectCategoryBranchIds,
  flattenCategoryTree,
  getCategorySubtreeHeight,
  isValidTaxonomySlug,
} from "@/components/admin/format";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  Field,
  FieldError,
  FilterTabs,
  getFieldDescribedBy,
  Icon,
  useSite,
} from "@/components/ui";
import { t, tf } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

type TaxonomyTab = "categories" | "tags";

function AdminTaxonomyPage() {
  const { locale, toast } = useSite();

  const [tab, setTab] = useState<TaxonomyTab>("categories");
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [categoryTree, setCategoryTree] = useState<CategoryTreeNode[]>([]);
  const [tags, setTags] = useState<TagRecord[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "unauthorized">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<CategoryRecord | null>(null);
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catParentId, setCatParentId] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catError, setCatError] = useState<string | null>(null);
  const [deleteCatTarget, setDeleteCatTarget] = useState<{
    cat: CategoryRecord;
    nextFocusId: string | null;
  } | null>(null);

  const [newTagName, setNewTagName] = useState("");
  const [newTagError, setNewTagError] = useState<string | null>(null);
  const [editingTag, setEditingTag] = useState<TagRecord | null>(null);
  const [tagEditName, setTagEditName] = useState("");
  const [tagEditSlug, setTagEditSlug] = useState("");
  const [tagEditError, setTagEditError] = useState<string | null>(null);
  const [deleteTagTarget, setDeleteTagTarget] = useState<{
    tag: TagRecord;
    nextFocusId: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const pendingPostDeleteFocusRef = useRef<{
    kind: "category" | "tag";
    nextFocusId: string | null;
  } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadTaxonomy = useCallback(async () => {
    setLoadState((prev) => (prev === "ready" ? prev : "loading"));
    try {
      const res = await adminApi.getTaxonomy();
      if (!mountedRef.current) return;
      setCategories(res.categories);
      setCategoryTree(res.categoryTree);
      setTags(res.tags);
      setLoadState("ready");
      if (pendingPostDeleteFocusRef.current) {
        const spec = pendingPostDeleteFocusRef.current;
        pendingPostDeleteFocusRef.current = null;
        requestAnimationFrame(() => {
          if (spec.kind === "category") {
            const target =
              (spec.nextFocusId
                ? document.querySelector<HTMLElement>(
                    `[data-category-row="${spec.nextFocusId}"] button`,
                  )
                : null) ?? document.getElementById("taxonomy-new-category-btn");
            target?.focus({ preventScroll: true });
          } else {
            const target =
              (spec.nextFocusId
                ? document.querySelector<HTMLElement>(`[data-tag-row="${spec.nextFocusId}"] button`)
                : null) ?? newTagInputRef.current;
            target?.focus({ preventScroll: true });
          }
        });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
        return;
      }
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    void loadTaxonomy();
  }, [loadTaxonomy]);

  // Valid parent choices preventing self-reference, descendant cycles, and depth > 3 (root=0, child=1, grandchild=2).
  const validParentChoices = useMemo(() => {
    const all = flattenCategoryTree(categoryTree);
    if (!editingCat) {
      return all.filter((opt) => opt.depth < 2);
    }
    const excluded = collectCategoryBranchIds(categories, editingCat.id);
    const subtreeHeight = getCategorySubtreeHeight(categories, editingCat.id);
    return all.filter((opt) => !excluded.has(opt.id) && opt.depth + 1 + subtreeHeight <= 2);
  }, [categories, categoryTree, editingCat]);

  const flatCategoryIds = useMemo(
    () => flattenCategoryTree(categoryTree).map((item) => item.id),
    [categoryTree],
  );

  function openCategoryDialog(category: CategoryRecord | null, presetParentId = "") {
    setEditingCat(category);
    setCatName(category?.name ?? "");
    setCatSlug(category?.slug ?? "");
    setCatParentId(category ? (category.parentId ?? "") : presetParentId);
    setCatDesc(category?.description ?? "");
    setCatError(null);
    setCatDialogOpen(true);
  }

  function toggleBranch(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSaveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = catName.trim();
    const cleanSlug = catSlug.trim().toLowerCase();
    if (!cleanName) {
      setCatError(t(locale, "adminCategoryExistsError"));
      return;
    }
    if (cleanSlug && !isValidTaxonomySlug(cleanSlug)) {
      setCatError(t(locale, "editorMetaSlugHint"));
      return;
    }

    setBusy(true);
    setCatError(null);
    try {
      if (editingCat) {
        await adminApi.updateCategory(editingCat.id, {
          name: cleanName,
          ...(cleanSlug && cleanSlug !== editingCat.slug ? { slug: cleanSlug } : {}),
          parentId: catParentId || null,
          description: catDesc.trim(),
        });
      } else {
        await adminApi.createCategory({
          name: cleanName,
          ...(cleanSlug ? { slug: cleanSlug } : {}),
          parentId: catParentId || null,
          description: catDesc.trim(),
        });
      }
      setCatDialogOpen(false);
      toast(t(locale, "saved"), "success");
      await loadTaxonomy();
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          setCatDialogOpen(false);
          setLoadState("unauthorized");
          return;
        }
        if (error.code === "category_cycle") setCatError(t(locale, "adminCategoryCycleError"));
        else if (error.code === "category_max_depth")
          setCatError(t(locale, "adminCategoryDepthError"));
        else if (error.code === "category_exists")
          setCatError(t(locale, "adminCategoryExistsError"));
        else setCatError(error.message);
      } else {
        setCatError(t(locale, "errorGeneric"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteCategory() {
    if (!deleteCatTarget) return;
    const { cat, nextFocusId } = deleteCatTarget;
    setBusy(true);
    try {
      await adminApi.deleteCategory(cat.id);
      pendingPostDeleteFocusRef.current = { kind: "category", nextFocusId };
      setDeleteCatTarget(null);
      toast(t(locale, "saved"), "success");
      await loadTaxonomy();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setDeleteCatTarget(null);
        setLoadState("unauthorized");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = newTagName.trim();
    if (!cleanName) {
      setNewTagError(t(locale, "adminTagNameRequired"));
      newTagInputRef.current?.focus();
      return;
    }
    setBusy(true);
    setNewTagError(null);
    try {
      await adminApi.createTag({ name: cleanName });
      setNewTagName("");
      toast(t(locale, "saved"), "success");
      await loadTaxonomy();
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          setLoadState("unauthorized");
          return;
        }
        if (error.code === "tag_exists") {
          setNewTagError(t(locale, "adminTagExistsError"));
          return;
        }
      }
      setNewTagError(t(locale, "errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  function openTagDialog(tag: TagRecord) {
    setEditingTag(tag);
    setTagEditName(tag.name);
    setTagEditSlug(tag.slug);
    setTagEditError(null);
  }

  async function handleSaveTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingTag) return;
    const cleanName = tagEditName.trim();
    const cleanSlug = tagEditSlug.trim().toLowerCase();
    if (!cleanName) {
      setTagEditError(t(locale, "adminTagNameRequired"));
      return;
    }
    if (cleanSlug && !isValidTaxonomySlug(cleanSlug)) {
      setTagEditError(t(locale, "editorMetaSlugHint"));
      return;
    }

    setBusy(true);
    setTagEditError(null);
    try {
      await adminApi.updateTag(editingTag.id, {
        name: cleanName,
        ...(cleanSlug && cleanSlug !== editingTag.slug ? { slug: cleanSlug } : {}),
      });
      setEditingTag(null);
      toast(t(locale, "saved"), "success");
      await loadTaxonomy();
    } catch (error) {
      if (error instanceof AdminApiError) {
        if (error.status === 401) {
          setEditingTag(null);
          setLoadState("unauthorized");
          return;
        }
        if (error.code === "tag_exists") {
          setTagEditError(t(locale, "adminTagExistsError"));
          return;
        }
      }
      setTagEditError(t(locale, "errorGeneric"));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteTag() {
    if (!deleteTagTarget) return;
    const { tag, nextFocusId } = deleteTagTarget;
    setBusy(true);
    try {
      await adminApi.deleteTag(tag.id);
      pendingPostDeleteFocusRef.current = { kind: "tag", nextFocusId };
      setDeleteTagTarget(null);
      toast(t(locale, "saved"), "success");
      await loadTaxonomy();
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setDeleteTagTarget(null);
        setLoadState("unauthorized");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  function renderCategoryBranch(nodes: readonly CategoryTreeNode[], isRoot = false) {
    if (nodes.length === 0) return null;
    return (
      <ul className={isRoot ? "tree tree-admin desk-panel" : undefined}>
        {nodes.map((node) => {
          const total = node.totalPostCount ?? node.postCount ?? 0;
          const direct = node.directPostCount ?? total;
          const hasChildren = node.children.length > 0;
          const isCollapsed = collapsedIds.has(node.id);
          const flatIdx = flatCategoryIds.indexOf(node.id);
          const nextFocusId = flatCategoryIds[flatIdx + 1] ?? flatCategoryIds[flatIdx - 1] ?? null;

          return (
            <li key={node.id} data-category-row={node.id}>
              <div className="desk-row">
                <div className="od-field">
                  <div className="od-cluster">
                    {hasChildren ? (
                      <Button
                        variant="icon"
                        aria-expanded={!isCollapsed}
                        aria-label={t(
                          locale,
                          isCollapsed ? "adminExpandCategory" : "adminCollapseCategory",
                        )}
                        onClick={() => toggleBranch(node.id)}
                      >
                        <Icon icon={isCollapsed ? ChevronRight : ChevronDown} size={15} />
                      </Button>
                    ) : null}
                    <span className="admin-note-title">{node.name}</span>
                  </div>
                  <div className="tree-branch-meta">
                    <span className="slug">/{node.slug}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {hasChildren
                        ? tf(locale, "adminCategoryBranchCounts", { direct, total })
                        : tf(locale, "articleCount", { count: total })}
                    </span>
                  </div>
                  {node.description ? <span className="meta">{node.description}</span> : null}
                </div>
                <div className="desk-row-actions">
                  <Button variant="quiet" disabled={busy} onClick={() => openCategoryDialog(node)}>
                    <Icon icon={Pencil} size={14} />
                    {t(locale, "edit")}
                  </Button>
                  <ActionMenu
                    label={t(locale, "moreActions")}
                    disabled={busy}
                    items={[
                      ...(node.depth < 3
                        ? [
                            {
                              id: "add-sub",
                              label: t(locale, "adminAddSubcategory"),
                              icon: FolderPlus,
                              onSelect: () => {
                                setCollapsedIds((prev) => {
                                  if (!prev.has(node.id)) return prev;
                                  const next = new Set(prev);
                                  next.delete(node.id);
                                  return next;
                                });
                                openCategoryDialog(null, node.id);
                              },
                            },
                          ]
                        : []),
                      { id: "sep-del", type: "separator", hidden: node.depth >= 3 },
                      {
                        id: "delete",
                        label: t(locale, "delete"),
                        icon: Trash2,
                        tone: "error",
                        onSelect: () => setDeleteCatTarget({ cat: node, nextFocusId }),
                      },
                    ]}
                  />
                </div>
              </div>
              {hasChildren && !isCollapsed ? renderCategoryBranch(node.children) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-labelledby="taxonomy-heading">
      <div className="page-head desk-heading">
        <h1 className="page-title" id="taxonomy-heading">
          {t(locale, "adminTaxonomyTitle")}
        </h1>
        {tab === "categories" && loadState !== "unauthorized" ? (
          <Button
            id="taxonomy-new-category-btn"
            variant="primary"
            onClick={() => openCategoryDialog(null)}
          >
            <Icon icon={Plus} size={15} />
            {t(locale, "adminNewCategory")}
          </Button>
        ) : null}
      </div>

      {loadState === "unauthorized" ? (
        <SessionExpiredNotice />
      ) : (
        <>
          <FilterTabs<TaxonomyTab>
            groupId="taxonomy-kind"
            ariaLabel={t(locale, "adminTaxonomyTitle")}
            value={tab}
            onChange={setTab}
            options={[
              {
                value: "categories",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminCategoriesTab"),
                  count: categories.length,
                }),
              },
              {
                value: "tags",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminTagsTab"),
                  count: tags.length,
                }),
              },
            ]}
          />

          {loadState === "error" ? (
            <div className="form-stack" style={{ paddingBlock: 20 }}>
              <FeedbackNote tone="error">{t(locale, "loadFailed")}</FeedbackNote>
              <div className="od-cluster">
                <Button onClick={() => void loadTaxonomy()}>
                  <Icon icon={RefreshCw} size={14} />
                  {t(locale, "retry")}
                </Button>
              </div>
            </div>
          ) : loadState === "loading" ? (
            <p className="empty">{t(locale, "loading")}</p>
          ) : tab === "categories" ? (
            categoryTree.length > 0 ? (
              renderCategoryBranch(categoryTree, true)
            ) : (
              <p className="empty">{t(locale, "adminCategoryEmpty")}</p>
            )
          ) : (
            <>
              <form className="taxonomy-form" onSubmit={handleCreateTag} noValidate>
                <Field label={t(locale, "adminNewTag")} htmlFor="new-tag-name" error={newTagError}>
                  <input
                    ref={newTagInputRef}
                    id="new-tag-name"
                    maxLength={64}
                    required
                    value={newTagName}
                    aria-invalid={newTagError ? "true" : undefined}
                    aria-describedby={getFieldDescribedBy("new-tag-name", {
                      error: Boolean(newTagError),
                    })}
                    onChange={(e) => {
                      setNewTagName(e.currentTarget.value);
                      if (newTagError) setNewTagError(null);
                    }}
                  />
                </Field>
                <Button type="submit" disabled={busy || !newTagName.trim()}>
                  <Icon icon={Plus} size={15} />
                  {t(locale, "add")}
                </Button>
              </form>

              <ul className="desk-list desk-panel">
                {tags.length === 0 ? (
                  <li className="empty">{t(locale, "adminTagEmpty")}</li>
                ) : (
                  tags.map((tag, idx) => {
                    const nextTagId = tags[idx + 1]?.id ?? tags[idx - 1]?.id ?? null;
                    return (
                      <li key={tag.id} className="desk-row taxonomy-row" data-tag-row={tag.id}>
                        <div className="od-field">
                          <span className="admin-note-title">{tag.name}</span>
                          <span className="meta">
                            <span className="slug">/{tag.slug}</span> ·{" "}
                            {tf(locale, "articleCount", { count: tag.postCount ?? 0 })}
                          </span>
                        </div>
                        <div className="desk-row-actions">
                          <Button
                            variant="quiet"
                            disabled={busy}
                            onClick={() => openTagDialog(tag)}
                          >
                            <Icon icon={Pencil} size={14} />
                            {t(locale, "edit")}
                          </Button>
                          <ActionMenu
                            label={t(locale, "moreActions")}
                            disabled={busy}
                            items={[
                              {
                                id: "delete",
                                label: t(locale, "delete"),
                                icon: Trash2,
                                tone: "error",
                                onSelect: () => setDeleteTagTarget({ tag, nextFocusId: nextTagId }),
                              },
                            ]}
                          />
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
            </>
          )}
        </>
      )}

      <Dialog
        open={catDialogOpen}
        onClose={() => !busy && setCatDialogOpen(false)}
        dismissible={!busy}
        title={t(locale, editingCat ? "adminEditCategory" : "adminNewCategory")}
        initialFocusSelector="#cat-name"
      >
        <form className="form-stack" onSubmit={handleSaveCategory} noValidate>
          <div className="form-grid">
            <Field label={t(locale, "adminCategoryName")} htmlFor="cat-name" required>
              <input
                id="cat-name"
                maxLength={64}
                required
                disabled={busy}
                value={catName}
                onChange={(e) => {
                  setCatName(e.currentTarget.value);
                  if (catError) setCatError(null);
                }}
              />
            </Field>

            <Field label={t(locale, "adminCategorySlug")} htmlFor="cat-slug">
              <input
                id="cat-slug"
                className="slug"
                maxLength={120}
                spellCheck={false}
                disabled={busy}
                value={catSlug}
                onChange={(e) => {
                  setCatSlug(e.currentTarget.value.toLowerCase());
                  if (catError) setCatError(null);
                }}
              />
            </Field>

            <Field
              label={t(locale, "adminCategoryParent")}
              htmlFor="cat-parent"
              hint={t(locale, "adminCategoryMaxDepthHint")}
              spanAll
            >
              <select
                id="cat-parent"
                disabled={busy}
                value={catParentId}
                aria-describedby={getFieldDescribedBy("cat-parent", { hint: true })}
                onChange={(e) => {
                  setCatParentId(e.currentTarget.value);
                  if (catError) setCatError(null);
                }}
              >
                <option value="">{t(locale, "adminCategoryTopLevel")}</option>
                {validParentChoices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.pathLabel}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t(locale, "adminCategoryDescription")} htmlFor="cat-desc" spanAll>
              <textarea
                id="cat-desc"
                rows={3}
                maxLength={300}
                disabled={busy}
                value={catDesc}
                onChange={(e) => setCatDesc(e.currentTarget.value)}
              />
            </Field>
          </div>

          <FieldError>{catError}</FieldError>

          <div className="od-cluster">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t(locale, "saving") : t(locale, "adminCategorySave")}
            </Button>
            <Button disabled={busy} onClick={() => setCatDialogOpen(false)}>
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={editingTag !== null}
        onClose={() => !busy && setEditingTag(null)}
        dismissible={!busy}
        title={t(locale, "adminEditTag")}
        initialFocusSelector="#tag-edit-name"
      >
        <form className="form-stack" onSubmit={handleSaveTag} noValidate>
          <div className="form-grid">
            <Field label={t(locale, "adminCategoryName")} htmlFor="tag-edit-name" required>
              <input
                id="tag-edit-name"
                maxLength={64}
                required
                disabled={busy}
                value={tagEditName}
                onChange={(e) => {
                  setTagEditName(e.currentTarget.value);
                  if (tagEditError) setTagEditError(null);
                }}
              />
            </Field>
            <Field label={t(locale, "adminCategorySlug")} htmlFor="tag-edit-slug">
              <input
                id="tag-edit-slug"
                className="slug"
                maxLength={120}
                spellCheck={false}
                disabled={busy}
                value={tagEditSlug}
                onChange={(e) => {
                  setTagEditSlug(e.currentTarget.value.toLowerCase());
                  if (tagEditError) setTagEditError(null);
                }}
              />
            </Field>
          </div>
          <FieldError>{tagEditError}</FieldError>
          <div className="od-cluster">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t(locale, "saving") : t(locale, "save")}
            </Button>
            <Button disabled={busy} onClick={() => setEditingTag(null)}>
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={deleteCatTarget !== null}
        onClose={() => setDeleteCatTarget(null)}
        onConfirm={() => void handleConfirmDeleteCategory()}
        title={t(locale, "adminDeleteCategory")}
        message={tf(locale, "adminDeleteCategoryConfirm", {
          name: deleteCatTarget?.cat.name ?? "",
        })}
        destructive
        busy={busy}
      />

      <ConfirmDialog
        open={deleteTagTarget !== null}
        onClose={() => setDeleteTagTarget(null)}
        onConfirm={() => void handleConfirmDeleteTag()}
        title={t(locale, "adminDeleteTag")}
        message={tf(locale, "adminDeleteTagConfirm", { name: deleteTagTarget?.tag.name ?? "" })}
        destructive
        busy={busy}
      />
    </section>
  );
}

export default function AdminTaxonomyPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <AdminTaxonomyPage />
    </AdminAppProvider>
  );
}
