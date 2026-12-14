import { Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { interpolate } from "@/i18n/format";
import { ArticleComments, type ArticleCommentsProps } from "./article-comments";
import { useVisitorBootstrap } from "./use-visitor-bootstrap";

type Props = Omit<ArticleCommentsProps, "visitor" | "onApprovedComment"> & {
  initialLikes: number;
  initialCount: number;
};

export default function ArticleEngagement({ initialLikes, initialCount, ...props }: Props) {
  const { messages, targetId, targetKind } = props;
  const visitor = useVisitorBootstrap(targetId, targetKind);
  const [likes, setLikes] = useState(initialLikes);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (targetKind === "page") return;
    document.querySelector("[data-like-count]")!.textContent = interpolate(messages.likesCount, {
      count: likes,
    });
    document.querySelector("[data-comment-count]")!.textContent = interpolate(
      messages.commentsCount,
      {
        count,
      },
    );
  }, [messages, count, likes, targetKind]);

  async function toggleLike() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/posts/${encodeURIComponent(targetId)}/like`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liked: !visitor.liked }),
      });
      if (!res.ok) throw new Error();
      const result = await res.json();
      visitor.setLikedState(result.liked);
      setLikes(result.likeCount);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {(targetKind === "post" || visitor.failed) && (
        <div className="reader-actions">
          {targetKind === "post" && (
            <Button
              aria-pressed={visitor.liked}
              disabled={!visitor.ready || busy}
              onClick={toggleLike}
            >
              <Icon icon={Heart} size={15} />
              {visitor.liked ? messages.liked : messages.like} <span className="meta">{likes}</span>
            </Button>
          )}
          {failed && (
            <span role="alert" className="meta" data-tone="error">
              {messages.errorGeneric}
            </span>
          )}
          {visitor.failed && (
            <div role="status" className="od-cluster">
              <span className="meta">{messages.visitorStatusLoadFailed}</span>
              <Button variant="quiet" onClick={() => void visitor.refresh()}>
                {messages.visitorReloadStatus}
              </Button>
            </div>
          )}
        </div>
      )}
      <ArticleComments
        {...props}
        visitor={visitor}
        onApprovedComment={() => setCount((value) => value + 1)}
      />
    </>
  );
}
