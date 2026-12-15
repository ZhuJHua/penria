import type { TiptapDoc } from "@penria/schema";
import katexCssUrl from "katex/dist/katex.min.css?url";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { adminApi, type MediaSummary, type PreviewResponse } from "@/components/admin/api";
import { Dialog, FeedbackNote, Icon } from "@/components/ui";
import { type Locale, t } from "@/i18n";
import { copyText } from "@/scripts/copy";
import { enhanceDiagrams } from "@/scripts/diagrams";
import { enhanceRichBlocks } from "@/scripts/rich-blocks";

interface PreviewDialogProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  title: string;
  excerpt: string;
  categoryName: string | null;
  cover: MediaSummary | null;
  contentJson: TiptapDoc;
  liveSlug: string | null;
  isPage?: boolean;
}

export function PreviewDialog({
  open,
  onClose,
  locale,
  title,
  excerpt,
  categoryName,
  cover,
  contentJson,
  liveSlug,
  isPage,
}: PreviewDialogProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse>();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPreview(undefined);
    setLoading(true);
    setError(null);
    adminApi
      .previewPost({ title, contentJson })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setError(t(locale, "errorGeneric"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, title, contentJson, locale]);

  return (
    <Dialog open={open} onClose={onClose} title={t(locale, "draftPreview")}>
      <div className="form-stack">
        {categoryName ? <p className="meta">{categoryName}</p> : null}
        <h3 className="article-title" style={{ fontSize: 28 }}>
          {title.trim() || t(locale, "untitled")}
        </h3>
        {excerpt.trim() ? <p className="meta">{excerpt}</p> : null}
        {cover ? (
          <figure className="article-cover">
            <img
              src={cover.url}
              alt={cover.originalName}
              width={cover.width ?? undefined}
              height={cover.height ?? undefined}
            />
          </figure>
        ) : null}

        {loading ? (
          <p className="meta">{t(locale, "loading")}</p>
        ) : error ? (
          <FeedbackNote tone="error" role="alert">
            {error}
          </FeedbackNote>
        ) : (
          preview && <PreviewBody preview={preview} locale={locale} />
        )}

        {liveSlug ? (
          <div className="od-cluster">
            <a
              className="button"
              href={`${isPage ? "" : "/posts"}/${encodeURIComponent(liveSlug)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon icon={ExternalLink} size={14} />
              {t(locale, "editorViewPublished")}
            </a>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

function PreviewBody({
  preview: { html, hasMath },
  locale,
}: {
  preview: PreviewResponse;
  locale: Locale;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current!;
    const main = document.getElementById("main")!;
    main.dataset.copied = t(locale, "copied");
    main.dataset.copyFailed = t(locale, "copyFailed");
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-copy-code]")) {
      button.textContent = t(locale, "copyCode");
      button.onclick = () =>
        void copyText(button, button.closest("figure")!.querySelector("pre")!.textContent);
    }
    const cleanupRich = enhanceRichBlocks(root);
    const cleanupDiagrams = enhanceDiagrams(root);
    return () => {
      cleanupRich();
      cleanupDiagrams?.();
    };
  }, [html, locale]);
  return (
    <>
      {hasMath && <link rel="stylesheet" href={katexCssUrl} />}
      <div ref={ref} className="penria-prose" dangerouslySetInnerHTML={{ __html: html }} />
    </>
  );
}
