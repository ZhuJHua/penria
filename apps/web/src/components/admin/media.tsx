import { Copy, RefreshCw, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminApiError, type AdminMediaItem, adminApi } from "@/components/admin/api";
import { copyToClipboard, formatByteSize } from "@/components/admin/format";
import { SessionExpiredNotice } from "@/components/admin/session-notice";
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  FilterTabs,
  Icon,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { formatIsoDate, t, tf } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

type MediaFilter = "all" | "public" | "private";

function AdminMediaPage() {
  const { locale, toast } = useSite();

  const [filter, setFilter] = useState<MediaFilter>("all");
  const [items, setItems] = useState<AdminMediaItem[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error" | "unauthorized">(
    "loading",
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [outsideFilterUpload, setOutsideFilterUpload] = useState<AdminMediaItem | null>(null);
  const [inUseNotice, setInUseNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<AdminMediaItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    item: AdminMediaItem;
    nextFocusId: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMedia = useCallback(async () => {
    setLoadState((prev) => (prev === "ready" ? prev : "loading"));
    try {
      const res = await adminApi.listMedia();
      if (!mountedRef.current) return;
      setItems(res.media);
      setLoadState("ready");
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
    void loadMedia();
  }, [loadMedia]);

  const filtered = useMemo(
    () => items.filter((item) => filter === "all" || item.visibility === filter),
    [filter, items],
  );

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    setOutsideFilterUpload(null);
    setInUseNotice(null);
    try {
      const uploaded = await adminApi.uploadMedia(file);
      setItems((prev) => [uploaded, ...prev.filter((m) => m.id !== uploaded.id)]);
      if (filter !== "all" && uploaded.visibility !== filter) {
        setOutsideFilterUpload(uploaded);
      }
      toast(t(locale, "adminMediaUploaded"), "success");
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
        return;
      }
      setUploadError(error instanceof AdminApiError ? error.message : t(locale, "errorGeneric"));
    } finally {
      setUploading(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const targetName = deleteTarget.item.originalName;
    setBusy(true);
    setInUseNotice(null);
    try {
      await adminApi.deleteMedia(deleteTarget.item.id);
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.item.id));
      setDeleteTarget(null);
      toast(t(locale, "adminMediaDeleted"), "success");
    } catch (error) {
      setDeleteTarget(null);
      if (error instanceof AdminApiError && error.status === 401) {
        setLoadState("unauthorized");
      } else if (error instanceof AdminApiError && error.code === "media_in_use") {
        setInUseNotice(`${targetName} — ${t(locale, "adminMediaInUse")}`);
        toast(t(locale, "adminMediaInUse"), "error");
      } else {
        toast(t(locale, "errorGeneric"), "error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="admin-media-heading">
      <div className="page-head desk-heading">
        <h1 className="page-title" id="admin-media-heading">
          {t(locale, "adminMediaTitle")}
        </h1>
        {loadState !== "unauthorized" ? (
          <>
            <input
              ref={fileInputRef}
              id="media-file-input"
              type="file"
              hidden
              disabled={uploading}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void handleUpload(file);
              }}
            />
            <Button
              id="media-upload-btn"
              variant="primary"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon icon={Upload} size={15} />
              {uploading ? t(locale, "saving") : t(locale, "adminMediaUploadLabel")}
            </Button>
          </>
        ) : null}
      </div>

      {loadState === "unauthorized" ? (
        <SessionExpiredNotice />
      ) : (
        <>
          <FilterTabs<MediaFilter>
            groupId="media-visibility"
            ariaLabel={t(locale, "adminMediaTitle")}
            value={filter}
            onChange={(next) => {
              setFilter(next);
              setOutsideFilterUpload(null);
            }}
            options={[
              {
                value: "all",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "all"),
                  count: items.length,
                }),
              },
              {
                value: "public",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminMediaPublic"),
                  count: items.filter((i) => i.visibility === "public").length,
                }),
              },
              {
                value: "private",
                label: tf(locale, "adminStatusCount", {
                  label: t(locale, "adminMediaPrivate"),
                  count: items.filter((i) => i.visibility === "private").length,
                }),
              },
            ]}
          />

          {uploadError ? (
            <div style={{ marginBlockStart: 12 }}>
              <FeedbackNote tone="error">{uploadError}</FeedbackNote>
            </div>
          ) : null}

          {outsideFilterUpload ? (
            <div className="surface-inset form-stack" style={{ marginBlockStart: 12 }}>
              <FeedbackNote tone="info">
                {tf(locale, "adminMediaUploadedOutsideFilter", {
                  name: outsideFilterUpload.originalName,
                })}
              </FeedbackNote>
              <div className="od-cluster">
                <Button
                  onClick={() => {
                    const target = outsideFilterUpload;
                    setFilter(target.visibility);
                    setOutsideFilterUpload(null);
                    requestAnimationFrame(() => {
                      document
                        .querySelector<HTMLElement>(`[data-media-row="${target.id}"] button`)
                        ?.focus({ preventScroll: true });
                    });
                  }}
                >
                  {t(locale, "adminMediaViewUploaded")}
                </Button>
              </div>
            </div>
          ) : null}

          {inUseNotice ? (
            <div style={{ marginBlockStart: 12 }}>
              <FeedbackNote tone="warning">{inUseNotice}</FeedbackNote>
            </div>
          ) : null}

          {loadState === "error" ? (
            <div className="form-stack" style={{ paddingBlock: 20 }}>
              <FeedbackNote tone="error">{t(locale, "loadFailed")}</FeedbackNote>
              <div className="od-cluster">
                <Button onClick={() => void loadMedia()}>
                  <Icon icon={RefreshCw} size={14} />
                  {t(locale, "retry")}
                </Button>
              </div>
            </div>
          ) : (
            <ul className="desk-list desk-panel" style={{ marginBlockStart: 12 }}>
              {loadState === "loading" ? (
                <li className="empty">{t(locale, "loading")}</li>
              ) : filtered.length === 0 ? (
                <li className="empty">{t(locale, "adminMediaEmpty")}</li>
              ) : (
                filtered.map((item, idx) => {
                  const dims = item.width && item.height ? `${item.width}×${item.height}` : null;
                  const detail = [
                    item.mimeType,
                    formatByteSize(item.sizeBytes),
                    dims,
                    formatIsoDate(item.createdAt),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const nextFocusId = filtered[idx + 1]?.id ?? filtered[idx - 1]?.id ?? null;

                  return (
                    <li key={item.id} className="desk-row media-row" data-media-row={item.id}>
                      <div className="od-field">
                        <div className="od-cluster media-detail">
                          <button
                            type="button"
                            className="quiet admin-note-title"
                            onClick={() => setPreviewItem(item)}
                          >
                            {item.originalName}
                          </button>
                          <SemanticStamp
                            tone={item.visibility === "public" ? "success" : undefined}
                          >
                            {t(
                              locale,
                              item.visibility === "public"
                                ? "adminMediaPublic"
                                : "adminMediaPrivate",
                            )}
                          </SemanticStamp>
                        </div>
                        <span className="meta">{detail}</span>
                      </div>

                      <div className="desk-row-actions">
                        <Button
                          onClick={async () => {
                            const ok = await copyToClipboard(item.url);
                            toast(
                              ok ? t(locale, "copied") : t(locale, "copyFailed"),
                              ok ? "success" : "warning",
                            );
                          }}
                        >
                          <Icon icon={Copy} size={14} />
                          {t(locale, "adminMediaCopyUrl")}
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
                              onSelect: () => setDeleteTarget({ item, nextFocusId }),
                            },
                          ]}
                        />
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </>
      )}

      <Dialog
        open={previewItem !== null}
        onClose={() => setPreviewItem(null)}
        title={previewItem?.originalName ?? ""}
      >
        {previewItem ? (
          <div className="form-stack">
            <p className="meta">
              {previewItem.mimeType} · {formatByteSize(previewItem.sizeBytes)}
            </p>
            {previewItem.mimeType.startsWith("image/") ? (
              <img
                src={previewItem.url}
                alt={previewItem.originalName}
                style={{ maxWidth: "100%", height: "auto" }}
              />
            ) : (
              <p className="meta">{t(locale, "adminMediaNoPreview")}</p>
            )}
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t(locale, "adminMediaDeleteTitle")}
        message={tf(locale, "adminMediaDeleteConfirm", {
          name: deleteTarget?.item.originalName ?? "",
        })}
        destructive
        busy={busy}
        returnFocusTo={() => {
          const nextId = deleteTarget?.nextFocusId;
          if (nextId) {
            const btn = document.querySelector<HTMLElement>(`[data-media-row="${nextId}"] button`);
            if (btn) return btn;
          }
          return document.getElementById("media-upload-btn");
        }}
      />
    </section>
  );
}

export default function AdminMediaPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <AdminMediaPage />
    </AdminAppProvider>
  );
}
