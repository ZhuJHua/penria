import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { engagementMessages } from "@/i18n";
import ArticleEngagement from "./article-engagement";
import type { PublicCommentItem } from "./types";

const root: PublicCommentItem = {
  id: "root",
  postId: "post",
  rootId: null,
  replyToId: null,
  replyToAuthorName: null,
  isAuthor: false,
  authorName: "Reader",
  authorUrl: null,
  avatarHash: null,
  contentHtml: "<p>First comment</p>",
  status: "approved",
  createdAt: "2026-11-01T10:00:00.000Z",
};
const reply = {
  ...root,
  id: "reply",
  rootId: root.id,
  replyToId: root.id,
  replyToAuthorName: root.authorName,
  isAuthor: true,
  authorName: "Author",
  contentHtml: "<p>First reply</p>",
};

describe("article engagement SSR", () => {
  it("renders approved post threads before visitor bootstrap", () => {
    const messages = engagementMessages("zh-CN");
    const html = renderToString(
      <ArticleEngagement
        messages={messages}
        targetKind="post"
        targetId="post"
        allowComments
        initialComments={[root, reply]}
        policy={{ moderation: "first-time", requireEmail: false, gravatarEnabled: false }}
        initialLikes={3}
        initialCount={2}
      />,
    );
    expect(html).toContain(messages.lettersTitle);
    expect(html).toContain(root.contentHtml);
    expect(html).toContain(reply.contentHtml);
    expect(html).not.toContain(messages.letterPendingSelf);
    expect(html).toContain('aria-pressed="false"');
  });

  it("renders the guestbook thread without post actions", () => {
    const messages = engagementMessages("en");
    const html = renderToString(
      <ArticleEngagement
        messages={messages}
        targetKind="page"
        targetId="message"
        allowComments
        initialComments={[{ ...root, postId: null, pageId: "message" }]}
        policy={{ moderation: "first-time", requireEmail: false, gravatarEnabled: false }}
        initialLikes={0}
        initialCount={1}
      />,
    );
    expect(html).toContain(root.contentHtml);
    expect(html).not.toContain("reader-actions");
    expect(html).not.toContain("aria-pressed");
  });
});
