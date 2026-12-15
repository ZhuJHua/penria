import { type Editor, EMPTY_PENRIA_DOC, PenriaEditor } from "@penria/editor/react";
import {
  type PageDto,
  type PageStatus,
  pageSlugSchema,
  RESERVED_PAGE_SLUGS,
  type TiptapDoc,
} from "@penria/schema";
import { ArrowLeft, Eye, ImagePlus, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminAppProvider } from "@/components/admin/admin-app-provider";
import { AdminApiError, adminApi } from "@/components/admin/api";
import {
  ALLOWED_AUDIO_MIME,
  ALLOWED_VIDEO_MIME,
  AUDIO_ACCEPT,
  getRichNodeLabels,
  IMAGE_ACCEPT,
  VIDEO_ACCEPT,
} from "@/components/admin/format";
import { Button, Checkline, Dialog, Icon, useSite } from "@/components/ui";
import { t } from "@/i18n";
import type { PageData } from "@/lib/site";
import { EditorFloatingMenus, type EditorMenusHandle } from "./editor-menus";
import { PreviewDialog } from "./preview-dialog";

export default function PageEditor({ page, id }: { page: PageData; id?: string }) {
  const [doc, setDoc] = useState<PageDto>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (id)
      adminApi
        .getPage(id)
        .then((result) => setDoc(result.page))
        .catch(() => setError(true));
  }, [id]);
  return (
    <AdminAppProvider page={page} variant="editor">
      {id && !doc ? (
        <p className="empty">{t(page.locale, error ? "errorGeneric" : "loading")}</p>
      ) : (
        <Workspace initial={doc} />
      )}
    </AdminAppProvider>
  );
}

function Workspace({ initial }: { initial?: PageDto }) {
  const { locale } = useSite();
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [showInNav, setNav] = useState(initial?.showInNav ?? false);
  const [navOrder, setOrder] = useState(initial?.navOrder ?? 0);
  const [allowComments, setComments] = useState(initial?.allowComments ?? false);
  const [contentJson, setDoc] = useState<TiptapDoc>(
    initial?.contentJson ?? structuredClone(EMPTY_PENRIA_DOC),
  );
  const [settings, setSettings] = useState(false);
  const [preview, setPreview] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const menus = useRef<EditorMenusHandle | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const position = useRef<number | undefined>(undefined);
  const pickCallback = useRef<
    ((asset: { url: string; id: string; originalName: string }) => void) | null
  >(null);
  const richNodeLabels = useMemo(() => getRichNodeLabels(locale), [locale]);
  const published = saved?.status === "published";
  const invalid = !pageSlugSchema.safeParse(slug).success;
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function save(status: PageStatus) {
    if (invalid) {
      setSettings(true);
      return;
    }
    const input = { title, slug, contentJson, status, showInNav, navOrder, allowComments };
    setBusy(true);
    setError("");
    try {
      const { page } = saved
        ? await adminApi.updatePage(saved.id, { ...input, expectedVersion: saved.version })
        : await adminApi.createPage(input);
      if (!saved) history.replaceState(null, "", `/admin/pages/${page.id}`);
      setSaved(page);
      setDirty(false);
    } catch (e) {
      const code = e instanceof AdminApiError ? e.code : "";
      setError(
        t(
          locale,
          code === "slug_conflict"
            ? "slugTaken"
            : code === "version_conflict"
              ? "pageConflict"
              : "editorStatusError",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function insert(files: File[], instance: Editor, pos?: number) {
    setError("");
    setBusy(true);
    try {
      for (const item of files) {
        const media = await adminApi.uploadMedia(item);
        if (ALLOWED_AUDIO_MIME.has(item.type)) {
          instance
            .chain()
            .focus(pos)
            .setAudio({
              src: media.url,
              mediaId: media.id,
              name: media.originalName,
              title: media.originalName.replace(/\.[^.]+$/, ""),
            })
            .run();
        } else if (ALLOWED_VIDEO_MIME.has(item.type)) {
          instance
            .chain()
            .focus(pos)
            .setVideo({
              src: media.url,
              mediaId: media.id,
              name: media.originalName,
            })
            .run();
        } else {
          instance
            .chain()
            .focus(pos)
            .setImage({
              src: media.url,
              mediaId: media.id,
              name: media.originalName,
              alt: media.originalName,
              width: media.width,
              height: media.height,
            })
            .run();
        }
        pos = undefined;
      }
    } catch {
      setError(t(locale, "errorGeneric"));
    } finally {
      setBusy(false);
    }
  }
  function openPicker(
    kind: "image" | "audio" | "video",
    opts: {
      pos?: number;
      onSelect?: (asset: { url: string; id: string; originalName: string }) => void;
    } = {},
  ) {
    const input = file.current;
    if (!input) return;
    position.current = opts.pos;
    pickCallback.current = opts.onSelect ?? null;
    input.accept = kind === "audio" ? AUDIO_ACCEPT : kind === "video" ? VIDEO_ACCEPT : IMAGE_ACCEPT;
    input.click();
  }
  return (
    <>
      <div className="desk editorbar">
        <div className="editor-top">
          <a className="quiet" href="/admin/pages">
            <Icon icon={ArrowLeft} size={15} />
            {t(locale, "navPages")}
          </a>
          <span className="meta" role="status">
            {t(
              locale,
              busy
                ? "editorStatusSaving"
                : dirty
                  ? "editorStatusUnsaved"
                  : published
                    ? "adminStatusPublished"
                    : "pageDraft",
            )}
          </span>
          <fieldset className="od-cluster editor-actions" disabled={busy}>
            <Button onClick={() => setSettings(true)}>
              <Icon icon={SlidersHorizontal} size={15} />
              {t(locale, "pageSettings")}
            </Button>
            <Button onClick={() => setPreview(true)}>
              <Icon icon={Eye} size={15} />
              {t(locale, "editorActionPreview")}
            </Button>
            <Button disabled={!title.trim()} onClick={() => save("draft")}>
              {t(locale, published ? "editorActionWithdraw" : "saveDraft")}
            </Button>
            <Button variant="primary" disabled={!title.trim()} onClick={() => save("published")}>
              {t(locale, published ? "editorActionUpdate" : "editorActionPublish")}
            </Button>
          </fieldset>
        </div>
      </div>
      <div className="prose-column editor-area">
        {error && (
          <p role="alert" data-tone="error">
            {error}
          </p>
        )}
        <input
          className="article-title editor-title"
          disabled={busy}
          maxLength={200}
          placeholder={t(locale, "pageTitle")}
          aria-label={t(locale, "pageTitle")}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setDirty(true);
          }}
        />
        <div className="od-cluster">
          <Button variant="quiet" onClick={() => setSettings(true)}>
            /{slug || t(locale, "editorMetaSlug")}
          </Button>
          <Button variant="quiet" disabled={busy} onClick={() => openPicker("image")}>
            <Icon icon={ImagePlus} size={15} />
            {t(locale, "editorToolImage")}
          </Button>
          <input
            hidden
            type="file"
            multiple
            ref={file}
            accept={IMAGE_ACCEPT}
            onChange={(event) => {
              const files = event.target.files ? [...event.target.files] : [];
              const onSelect = pickCallback.current;
              const pos = position.current;
              pickCallback.current = null;
              position.current = undefined;
              event.target.value = "";
              if (files.length === 0) return;
              if (onSelect) {
                setError("");
                setBusy(true);
                void adminApi
                  .uploadMedia(files[0]!)
                  .then((media) =>
                    onSelect({ url: media.url, id: media.id, originalName: media.originalName }),
                  )
                  .catch(() => setError(t(locale, "errorGeneric")))
                  .finally(() => setBusy(false));
                return;
              }
              if (editor) void insert(files, editor, pos);
            }}
          />
        </div>
        <div className="editor-body">
          <PenriaEditor
            content={contentJson}
            editable={!busy}
            placeholder={t(locale, "editorBodyPlaceholder")}
            ariaLabel={t(locale, "pageBody")}
            codeBlockLabel={t(locale, "editorToolCodeBlock")}
            codeLanguageLabel={t(locale, "editorCodeLanguage")}
            plainTextLabel={t(locale, "editorCodePlainText")}
            richNodeLabels={richNodeLabels}
            onEditorReady={setEditor}
            onChange={(doc) => {
              setDoc(doc);
              setDirty(true);
            }}
            onSelectionChange={() => menus.current?.scheduleUpdate()}
            onFocusChange={() => menus.current?.scheduleUpdate()}
            onKeyDown={(event) => menus.current?.handleEditorKeyDown(event) ?? false}
            onMediaFiles={insert}
            onPickMediaAsset={(kind, onSelect) => openPicker(kind, { onSelect })}
          />
        </div>
      </div>
      <EditorFloatingMenus
        editor={editor}
        locale={locale}
        menusRef={menus}
        disabled={busy || settings || preview}
        onPickInlineImage={(pos) => openPicker("image", { pos })}
        onPickInlineAudio={(pos) => openPicker("audio", { pos })}
        onPickInlineVideo={(pos) => openPicker("video", { pos })}
      />
      <Dialog
        variant="drawer"
        title={t(locale, "pageSettings")}
        open={settings}
        onClose={() => setSettings(false)}
      >
        <fieldset className="form-stack" onChange={() => setDirty(true)} disabled={busy}>
          <label className="field">
            {t(locale, "editorMetaSlug")}
            <input
              autoComplete="off"
              maxLength={120}
              value={slug}
              aria-invalid={invalid}
              onChange={(e) => setSlug(e.target.value.trim().toLowerCase())}
            />
          </label>
          {invalid && (
            <p className="meta" role="status">
              {t(locale, RESERVED_PAGE_SLUGS.has(slug) ? "slugReserved" : "slugInvalid")}
            </p>
          )}
          <Checkline
            id="show-nav"
            label={t(locale, "showInNav")}
            checked={showInNav}
            onChange={(e) => setNav(e.target.checked)}
          />
          {showInNav && (
            <label className="field">
              {t(locale, "navOrder")}
              <input
                type="number"
                step={1}
                value={navOrder}
                onChange={(e) => setOrder(Math.trunc(Number(e.target.value)))}
              />
            </label>
          )}
          <Checkline
            id="page-comments"
            label={t(locale, "editorMetaAllowComments")}
            checked={allowComments}
            onChange={(e) => setComments(e.target.checked)}
          />
          <Button variant="primary" disabled={invalid} onClick={() => setSettings(false)}>
            {t(locale, "editorMetaDone")}
          </Button>
        </fieldset>
      </Dialog>
      <PreviewDialog
        isPage
        open={preview}
        onClose={() => setPreview(false)}
        locale={locale}
        title={title}
        contentJson={contentJson}
        excerpt=""
        categoryName={null}
        cover={null}
        liveSlug={published ? saved.slug : null}
      />
    </>
  );
}
