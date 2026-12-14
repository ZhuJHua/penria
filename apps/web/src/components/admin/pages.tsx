import type { PageDto } from "@penria/schema";
import { useEffect, useState } from "react";
import { Button, SemanticStamp, useSite } from "@/components/ui";
import { t } from "@/i18n";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";
import { adminApi } from "./api";

export default function Pages({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="admin">
      <PageList />
    </AdminAppProvider>
  );
}

function PageList() {
  const { locale } = useSite();
  const [items, setItems] = useState<PageDto[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    adminApi
      .listPages()
      .then(({ pages }) => setItems(pages))
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  }, []);
  async function remove(id: string) {
    if (!confirm(t(locale, "contentDelete"))) return;
    setBusy(true);
    setError(false);
    try {
      await adminApi.deletePage(id);
      setItems(items.filter((page) => page.id !== id));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-head desk-heading">
        <h1 className="page-title">{t(locale, "navPages")}</h1>
        <a className="button primary" href="/admin/pages/new">
          {t(locale, "newPage")}
        </a>
      </div>
      {error ? (
        <p role="alert" data-tone="error">
          {t(locale, "errorGeneric")}
        </p>
      ) : (
        !items.length && <p className="empty">{t(locale, busy ? "loading" : "pagesEmpty")}</p>
      )}
      <ul className="desk-list">
        {items.map((page) => (
          <li className="desk-row" key={page.id}>
            <div className="od-field">
              <a className="desk-article desk-title-link" href={`/admin/pages/${page.id}`}>
                {page.title}
              </a>
              <div className="od-cluster meta">
                <a href={`/${page.slug}${page.status === "draft" ? "?preview=draft" : ""}`}>
                  /{page.slug}
                </a>
                <SemanticStamp>
                  {t(locale, page.status === "draft" ? "pageDraft" : "adminStatusPublished")}
                </SemanticStamp>
                {page.showInNav && <SemanticStamp>{t(locale, "showInNav")}</SemanticStamp>}
                {page.allowComments && (
                  <SemanticStamp>{t(locale, "editorMetaAllowComments")}</SemanticStamp>
                )}
              </div>
            </div>
            <div className="od-cluster">
              <a className="quiet" href={`/admin/pages/${page.id}`}>
                {t(locale, "edit")}
              </a>
              <Button variant="quiet" disabled={busy} onClick={() => remove(page.id)}>
                {t(locale, "delete")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
