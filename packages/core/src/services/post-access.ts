import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Post, PostRepository } from "../db/repositories/types";
import { PostError } from "../errors";

const options = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const format = "scrypt$131072$8$1";
const MAX_SCRYPT_QUEUE = 16;
const SCRYPT_QUEUE_TIMEOUT_MS = 10_000;
let active = 0;
const waiting: Array<() => void> = [];
async function withPasswordSlot<T>(run: () => Promise<T>) {
  if (active >= 2) {
    if (waiting.length >= MAX_SCRYPT_QUEUE) {
      throw new PostError("service_busy", 503, "Too many concurrent password operations");
    }
    await new Promise<void>((resolve, reject) => {
      const entry = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        const idx = waiting.indexOf(entry);
        if (idx !== -1) waiting.splice(idx, 1);
        reject(new PostError("service_busy", 503, "Password operation timed out"));
      }, SCRYPT_QUEUE_TIMEOUT_MS);
      timer.unref();
      waiting.push(entry);
    });
  } else {
    active++;
  }
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, options, (err, key) => (err ? reject(err) : resolve(key))),
  );
}
export async function hashPostPassword(password: string) {
  const salt = randomBytes(16);
  const key = await withPasswordSlot(() => derive(password, salt));
  return [format, salt.toString("base64url"), key.toString("base64url")].join("$");
}
export async function verifyPostPassword(
  password: string,
  hash: string,
  beforeVerify?: () => Promise<void>,
) {
  const [algorithm, n, r, p, salt, key, ...extra] = hash.split("$");
  if ([algorithm, n, r, p].join("$") !== format || !salt || !key || extra.length) return false;
  const expected = Buffer.from(key, "base64url");
  if (expected.length !== 32) return false;
  const actual = await withPasswordSlot(async () => {
    await beforeVerify?.();
    return derive(password, Buffer.from(salt, "base64url"));
  });
  return timingSafeEqual(expected, actual);
}

export interface PostViewer {
  isAdmin?: boolean;
  unlockToken?: string | null;
}
export type AccessPost = Pick<
  Post,
  "id" | "status" | "publishedAt" | "visibility" | "passwordHash"
>;
export type PostAccess =
  | { kind: "missing" }
  | { kind: "locked"; id: string }
  | { kind: "readable"; id: string };
export function isLive(post: Pick<Post, "status" | "publishedAt">, now: Date) {
  return post.status === "published" && (!post.publishedAt || post.publishedAt <= now);
}
export function isIndexable(post: AccessPost, now: Date) {
  return isLive(post, now) && post.visibility === "public" && !post.passwordHash;
}
function signature(secret: string, id: string, passwordHash: string, expiresAt: number) {
  const fingerprint = createHash("sha256").update(passwordHash).digest("base64url");
  return createHmac("sha256", secret)
    .update(["post-unlock", id, fingerprint, expiresAt].join(":"))
    .digest();
}
export function resolveAccess(
  post: AccessPost | undefined,
  viewer: PostViewer = {},
  secret?: string,
  now = new Date(),
): PostAccess {
  if (!post || !isLive(post, now) || (!viewer.isAdmin && post.visibility === "private"))
    return { kind: "missing" };
  if (!post.passwordHash || viewer.isAdmin) return { kind: "readable", id: post.id };
  if (secret && viewer.unlockToken) {
    const [expires, mac, ...rest] = viewer.unlockToken.split(".");
    const expiresAt = Number(expires);
    if (!rest.length && mac && Number.isSafeInteger(expiresAt) && expiresAt > now.getTime()) {
      const expected = signature(secret, post.id, post.passwordHash, expiresAt).toString(
        "base64url",
      );
      const actual = Buffer.from(mac);
      if (actual.length === expected.length && timingSafeEqual(actual, Buffer.from(expected)))
        return { kind: "readable", id: post.id };
    }
  }
  return { kind: "locked", id: post.id };
}

export class PostAccessService {
  constructor(
    private readonly posts: PostRepository,
    private readonly secret: string,
    private readonly baseOrigin?: string,
  ) {}
  resolveAccess(post: AccessPost | undefined, viewer?: PostViewer, now?: Date) {
    return resolveAccess(post, viewer, this.secret, now);
  }
  async unlock(id: string, password: string, beforeVerify?: () => Promise<void>) {
    const now = new Date();
    const post = await this.posts.findById(id);
    if (!post?.passwordHash || this.resolveAccess(post, {}, now).kind !== "locked") return null;
    if (!(await verifyPostPassword(password, post.passwordHash, beforeVerify))) return null;
    const expiresAt = now.getTime() + 86400000;
    return {
      token:
        expiresAt +
        "." +
        signature(this.secret, id, post.passwordHash, expiresAt).toString("base64url"),
      expiresAt,
    };
  }
  async canReadMedia(id: string, viewerFor: (postId: string) => PostViewer) {
    const references = await this.posts.findReferencingMedia(id, this.baseOrigin);
    return references.some(
      (post) => this.resolveAccess(post, viewerFor(post.id)).kind === "readable",
    );
  }
  requestHash(input: unknown) {
    return createHmac("sha256", this.secret)
      .update("post-create:")
      .update(JSON.stringify(input))
      .digest("hex");
  }
}

export function draftProtection(
  post: Post,
  visibility = post.draftSnapshotJson?.visibility ?? post.visibility,
  passwordHash?: string | null,
) {
  const hash =
    passwordHash === undefined
      ? post.draftSnapshotJson
        ? post.draftPasswordHash
        : post.passwordHash
      : passwordHash;
  if (visibility === "private" && hash)
    throw new PostError(
      "invalid_password",
      400,
      "Remove the password before making the post private",
    );
  return { visibility, passwordHash: hash };
}
