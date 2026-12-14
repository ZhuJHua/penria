import type { Moment } from "@penria/schema";
import { ImagePlus, Lock, Pin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Checkline, Icon, useSite } from "@/components/ui";
import { formatIsoDate, t } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";
import { AdminApiError, adminApi } from "./api";
import { momentPatch } from "./moment-patch";

export default function Moments({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <Timeline />
    </AdminAppProvider>
  );
}

function Timeline() {
  const { locale } = useSite();
  const [items, setItems] = useState<Moment[]>([]);
  const [editing, edit] = useState<Moment | null>(null);
  const [conflict, setConflict] = useState(false);
  const [page, setPage] = useState(1);
  const [composerKey, resetComposer] = useState(0);
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    adminApi
      .listMoments(page)
      .then(({ moments }) => {
        if (!active) return;
        if (!moments.length && page > 1) setPage(page - 1);
        setItems(moments);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, revision]);
  async function commit(action: () => Promise<unknown>, reset = false) {
    setBusy(true);
    setFailed(false);
    setConflict(false);
    try {
      await action();
      edit(null);
      if (reset) {
        setPage(1);
        resetComposer((value) => value + 1);
      }
      reload((value) => value + 1);
    } catch (error) {
      if (error instanceof AdminApiError && error.code === "moment_conflict") setConflict(true);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="page-head">
        <h1 className="page-title">{t(locale, "navMoments")}</h1>
      </header>
      {failed && (
        <p role="alert" data-tone="error">
          {t(locale, "errorGeneric")}
        </p>
      )}
      {conflict && (
        <div role="alert" className="od-cluster">
          {t(locale, "momentConflict")}
          <Button
            onClick={() => {
              edit(null);
              setConflict(false);
              reload((value) => value + 1);
            }}
          >
            {t(locale, "reloadMoments")}
          </Button>
        </div>
      )}
      <div hidden={!!editing}>
        <Composer key={composerKey} busy={busy} commit={commit} />
      </div>
      {loading ? (
        <p className="empty">{t(locale, "loading")}</p>
      ) : !items.length ? (
        <p className="empty">{t(locale, "momentsEmpty")}</p>
      ) : null}
      <ul className="desk-list">
        {items.map((item) => (
          <li key={item.id} className="desk-moment">
            {editing?.id === item.id ? (
              <Composer note={editing} busy={busy} commit={commit} cancel={() => edit(null)} />
            ) : (
              <>
                <div className="od-cluster meta">
                  <time dateTime={item.createdAt}>{formatIsoDate(item.createdAt)}</time>
                  {item.pinned && <Icon icon={Pin} size={14} />}
                  {item.visibility === "private" && <Icon icon={Lock} size={14} />}
                  {item.tags.map((tag) => `#${tag}`).join(" ")}
                </div>
                <div
                  className="penria-prose"
                  dangerouslySetInnerHTML={{ __html: item.contentHtml }}
                />
                <fieldset className="od-cluster" disabled={busy || !!editing}>
                  <Button variant="quiet" onClick={() => edit(item)}>
                    {t(locale, "edit")}
                  </Button>
                  <Button
                    variant="quiet"
                    aria-pressed={item.pinned}
                    onClick={() =>
                      commit(() =>
                        adminApi.updateMoment(item.id, {
                          expectedUpdatedAt: item.updatedAt,
                          pinned: !item.pinned,
                        }),
                      )
                    }
                  >
                    {t(locale, item.pinned ? "unpinMoment" : "pinMoment")}
                  </Button>
                  <Button
                    variant="quiet"
                    aria-pressed={item.visibility === "private"}
                    onClick={() =>
                      commit(() =>
                        adminApi.updateMoment(item.id, {
                          expectedUpdatedAt: item.updatedAt,
                          visibility: item.visibility === "private" ? "public" : "private",
                        }),
                      )
                    }
                  >
                    {t(locale, item.visibility === "private" ? "visibilityPublic" : "momentOnlyMe")}
                  </Button>
                  <Button
                    variant="quiet"
                    onClick={() => {
                      if (confirm(t(locale, "contentDelete")))
                        void commit(() => adminApi.deleteMoment(item.id));
                    }}
                  >
                    {t(locale, "delete")}
                  </Button>
                </fieldset>
              </>
            )}
          </li>
        ))}
      </ul>
      <fieldset className="od-cluster" disabled={!!editing || busy || loading}>
        {page > 1 && (
          <Button variant="quiet" onClick={() => setPage(page - 1)}>
            {t(locale, "paginationPrev")}
          </Button>
        )}
        {items.length === 20 && (
          <Button variant="quiet" onClick={() => setPage(page + 1)}>
            {t(locale, "paginationNext")}
          </Button>
        )}
      </fieldset>
    </>
  );
}
function Composer({
  note,
  busy,
  commit,
  cancel,
}: {
  note?: Moment;
  busy: boolean;
  commit: (action: () => Promise<unknown>, reset?: boolean) => Promise<void>;
  cancel?: () => void;
}) {
  const { locale } = useSite();
  const file = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [contentMd, setContent] = useState(note?.contentMd ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [privateNote, setPrivate] = useState(note?.visibility === "private");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [upload, setUpload] = useState(false);
  const [failed, setFailed] = useState(false);
  const names =
    note && tags === note.tags.join(", ")
      ? note.tags
      : [
          ...new Set(
            tags
              .split(/[,，]/)
              .map((tag) => tag.trim())
              .filter(Boolean),
          ),
        ];
  const invalid = names.length > 12 || names.some((name) => name.length > 32);
  async function attach(image: File) {
    const start = input.current!.selectionStart;
    setUpload(true);
    setFailed(false);
    try {
      const media = await adminApi.uploadMedia(image);
      setContent(
        (text) => `${text.slice(0, start)}\n![](/api/media/${media.id})\n${text.slice(start)}`,
      );
    } catch {
      setFailed(true);
    } finally {
      setUpload(false);
    }
  }
  return (
    <fieldset disabled={busy || upload} className="form-stack moment-compose">
      <textarea
        className="input"
        rows={5}
        ref={input}
        aria-label={t(locale, "navMoments")}
        placeholder={t(locale, "momentWrite")}
        maxLength={10000}
        value={contentMd}
        onChange={(e) => setContent(e.target.value)}
      />
      <input
        className="input"
        aria-invalid={invalid}
        aria-label={t(locale, "editorMetaTags")}
        placeholder={t(locale, "momentTags")}
        value={tags}
        onChange={(e) => setTags(e.target.value)}
      />
      {invalid && (
        <p role="alert" data-tone="error">
          {t(locale, "momentTagLimit")}
        </p>
      )}
      <input
        type="file"
        hidden
        ref={file}
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        onChange={(e) => {
          const image = e.target.files?.[0];
          if (image) void attach(image);
          e.target.value = "";
        }}
      />
      {failed && (
        <p role="alert" data-tone="error">
          {t(locale, "errorGeneric")}
        </p>
      )}
      <div className="od-cluster">
        <Button variant="quiet" onClick={() => file.current?.click()}>
          <Icon icon={ImagePlus} size={16} />
          {t(locale, "editorToolImage")}
        </Button>
        <select
          className="quiet"
          aria-label={t(locale, "visibility")}
          value={privateNote ? "private" : "public"}
          onChange={(event) => setPrivate(event.target.value === "private")}
        >
          <option value="public">{t(locale, "visibilityPublic")}</option>
          <option value="private">{t(locale, "momentOnlyMe")}</option>
        </select>
        <Checkline
          id={note ? "edit-pin-moment" : "pin-moment"}
          label={t(locale, "pinMoment")}
          checked={pinned}
          onChange={(e) => setPinned(e.target.checked)}
        />
        {cancel && (
          <Button variant="quiet" onClick={cancel}>
            {t(locale, "cancel")}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={!contentMd.trim() || invalid || contentMd.length > 10000}
          onClick={() => {
            const data = {
              contentMd,
              tags: names,
              pinned,
              visibility: privateNote ? ("private" as const) : ("public" as const),
            };
            void commit(
              () =>
                note
                  ? adminApi.updateMoment(note.id, momentPatch(note, data))
                  : adminApi.createMoment(data),
              !note,
            );
          }}
        >
          {t(locale, note ? "save" : "editorActionPublish")}
        </Button>
      </div>
    </fieldset>
  );
}
