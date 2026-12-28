import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { PostRepository } from "../db/repositories/types";
import { MemoryCache } from "../providers/cache/memory";
import type { RateLimiter } from "../providers/cache/rate-limit";
import { type PostViewer, resolveAccess } from "./post-access";

const BOT_UA_PATTERN =
  /bot|crawl|spider|slurp|mediapartners|headless|phantom|playwright|puppeteer|selenium|curl|wget|python-requests|go-http-client|node-fetch|axios|lighthouse|pingdom|uptime|facebookexternalhit|twitterbot|slackbot|discordbot|whatsapp|telegrambot|bytespider|gptbot|claudebot/i;

const VIEW_DEDUP_TTL_MS = 60 * 60 * 1000;
const VIEW_DEDUP_CAPACITY = 10_000;
const FLUSH_INTERVAL_MS = 15_000;

export class EngagementService {
  private readonly recentViews = new MemoryCache<true>(VIEW_DEDUP_CAPACITY);
  private readonly pendingViews = new Map<string, number>();
  private readonly flushTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly posts: PostRepository,
    private readonly rateLimit: RateLimiter,
    private readonly secret: string,
  ) {
    this.flushTimer = setInterval(() => {
      void this.flushViews().catch((error) => console.error("Failed to flush view counts", error));
    }, FLUSH_INTERVAL_MS);
    this.flushTimer.unref();
  }

  private hash(purpose: string, raw: string): string {
    return createHmac("sha256", this.secret).update(`${purpose}:${raw}`).digest("hex");
  }

  visitor(cookie?: string | null) {
    const match = /^([a-zA-Z0-9_-]{32})\.([a-f0-9]{64})$/.exec(cookie ?? "");
    if (
      match &&
      timingSafeEqual(Buffer.from(match[2]!), Buffer.from(this.hash("visitor", match[1]!)))
    )
      return { token: match[1]! };
    const token = randomBytes(24).toString("base64url");
    return { token, cookie: `${token}.${this.hash("visitor", token)}` };
  }

  async recordView(
    postId: string,
    visitorId: string,
    clientIp: string,
    userAgent: string,
    viewer: PostViewer = {},
  ): Promise<{ counted: boolean }> {
    if (!userAgent || BOT_UA_PATTERN.test(userAgent)) return { counted: false };
    const post = await this.posts.findById(postId);
    if (resolveAccess(post, viewer, this.secret).kind !== "readable") {
      return { counted: false };
    }
    const limit = this.rateLimit("view", this.hash("ip", clientIp || "unknown"), 120, 60_000);
    if (!limit.allowed) return { counted: false };
    const dedupKey = `${postId}:${this.hash("view", visitorId)}`;
    if (this.recentViews.get(dedupKey)) return { counted: false };
    this.recentViews.set(dedupKey, true, VIEW_DEDUP_TTL_MS);
    this.pendingViews.set(postId, (this.pendingViews.get(postId) ?? 0) + 1);
    return { counted: true };
  }

  async flushViews(): Promise<number> {
    if (!this.pendingViews.size) return 0;
    const batch = new Map(this.pendingViews);
    this.pendingViews.clear();
    let total = 0;
    for (const delta of batch.values()) total += delta;
    try {
      await this.posts.incrementViewsBatch(batch);
      return total;
    } catch (error) {
      // Re-merge unsaved view counts so transient DB failures retry on the next tick.
      for (const [postId, delta] of batch) {
        this.pendingViews.set(postId, (this.pendingViews.get(postId) ?? 0) + delta);
      }
      throw error;
    }
  }

  async setLike(
    postId: string,
    visitorId: string,
    liked: boolean,
    viewer: PostViewer = {},
  ): Promise<{ liked: boolean; likeCount: number } | null> {
    const post = await this.posts.findById(postId);
    if (resolveAccess(post, viewer, this.secret).kind !== "readable") {
      return null;
    }
    const visitorHash = this.hash("like", visitorId);
    return this.posts.setLike(
      postId,
      visitorHash,
      liked,
      (current) => resolveAccess(current, viewer, this.secret).kind === "readable",
    );
  }

  async hasLiked(postId: string, visitorId: string, viewer: PostViewer = {}): Promise<boolean> {
    if (resolveAccess(await this.posts.findById(postId), viewer, this.secret).kind !== "readable")
      return false;
    return this.posts.hasLiked(postId, this.hash("like", visitorId));
  }

  async stop(flush = true): Promise<void> {
    clearInterval(this.flushTimer);
    if (flush) await this.flushViews();
  }
}
