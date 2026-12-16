import { randomBytes } from "node:crypto";
import { meilisearchUrlSchema, type SetupProbeStatus } from "../../../../shared/schema";
import { SearchUnavailableError } from "../../errors";
import type { DnsLookupFn } from "../../setup/ssrf";
import { requestMeili } from "./http";
import type { SearchDocument, SearchProvider, SearchStatus } from "./types";

const MAX_PROBE_BODY_BYTES = 64 * 1024;
const DEFAULT_SEARCH_TIMEOUT_MS = 5_000;
const TASK_TIMEOUT_MS = 30_000;
const REINDEX_BATCH_SIZE = 500;

interface MeiliTaskResponse {
  taskUid?: number;
  uid?: number;
  status?: "enqueued" | "processing" | "succeeded" | "failed" | "canceled";
  error?: { code?: string; message?: string };
}

class MeiliStatusError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function readCappedText(response: Response, maxBytes: number): Promise<string> {
  const body = response.body;
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Response body exceeded size limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function normalizeMeilisearchBaseUrl(rawUrl: string): URL {
  const parsed = new URL(meilisearchUrlSchema.parse(rawUrl));
  if (!parsed.pathname.endsWith("/")) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  return parsed;
}

function buildMeilisearchEndpoint(base: URL, relativePath: string): URL {
  return new URL(relativePath.replace(/^\/+/, ""), base);
}

function buildHeaders(apiKey?: string, hasBody = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasBody) headers["Content-Type"] = "application/json";
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

export class MeilisearchProvider implements SearchProvider {
  private readonly baseUrl: URL;
  private readonly apiKey?: string;
  private readonly indexName: string;
  private current: SearchStatus = "warming";
  private reindexing = false;
  // Buffers concurrent upsert/remove calls during reindexAll so live mutations are never lost to stale snapshots.
  private pendingMutations = new Map<string, SearchDocument | null>();

  constructor({
    url,
    apiKey,
    indexName = "penria_posts",
  }: {
    url: string;
    apiKey?: string;
    indexName?: string;
  }) {
    this.baseUrl = normalizeMeilisearchBaseUrl(url);
    this.apiKey = apiKey;
    this.indexName = indexName;
  }

  private async requestJson<T>(
    path: string,
    init: { method: string; body?: string },
    timeoutMs = DEFAULT_SEARCH_TIMEOUT_MS,
  ): Promise<{ status: number; data: T }> {
    const response = await requestMeili(buildMeilisearchEndpoint(this.baseUrl, path), {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      headers: buildHeaders(this.apiKey, init.body !== undefined),
    });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { status: response.status, data: data as T };
  }

  private async waitForTask(
    taskUid: number,
    options: { ignoreErrorCodes?: readonly string[]; timeoutMs?: number } = {},
  ): Promise<void> {
    const deadline = Date.now() + (options.timeoutMs ?? TASK_TIMEOUT_MS);
    let delay = 40;
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Meilisearch task ${taskUid} timed out`);
      }
      const { status, data } = await this.requestJson<MeiliTaskResponse>(
        `/tasks/${taskUid}`,
        { method: "GET" },
        Math.min(remaining, DEFAULT_SEARCH_TIMEOUT_MS),
      );
      if (status < 200 || status >= 300) {
        throw new Error(`Meilisearch task poll failed (${status})`);
      }
      if (data?.status === "succeeded") return;
      if (data?.status === "failed" || data?.status === "canceled") {
        const code = data.error?.code;
        if (code && options.ignoreErrorCodes?.includes(code)) return;
        throw new Error(data.error?.message || `Meilisearch task ${taskUid} ${data.status}`);
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(250, delay * 2);
    }
  }

  private async createIndexIfMissing(indexUid: string): Promise<void> {
    const created = await this.requestJson<MeiliTaskResponse>("/indexes", {
      method: "POST",
      body: JSON.stringify({ uid: indexUid, primaryKey: "id" }),
    });
    if (created.status >= 200 && created.status < 300 && created.data?.taskUid !== undefined) {
      await this.waitForTask(created.data.taskUid, {
        ignoreErrorCodes: ["index_already_exists"],
      });
    } else if (created.data?.error?.code !== "index_already_exists" && created.status !== 409) {
      throw new MeiliStatusError(
        `Meilisearch create index failed (${created.status})`,
        created.status,
      );
    }
  }

  private async configureIndex(indexUid: string): Promise<void> {
    await this.createIndexIfMissing(indexUid);
    const encoded = encodeURIComponent(indexUid);
    const settings = await this.requestJson<MeiliTaskResponse>(`/indexes/${encoded}/settings`, {
      method: "PATCH",
      body: JSON.stringify({
        searchableAttributes: ["title", "excerpt", "contentText"],
        displayedAttributes: ["id"],
      }),
    });
    if (settings.status < 200 || settings.status >= 300 || settings.data?.taskUid === undefined) {
      throw new MeiliStatusError(
        `Meilisearch update settings failed (${settings.status})`,
        settings.status,
      );
    }
    await this.waitForTask(settings.data.taskUid);
  }

  private async deleteIndex(indexUid: string): Promise<void> {
    const encoded = encodeURIComponent(indexUid);
    const res = await this.requestJson<MeiliTaskResponse>(`/indexes/${encoded}`, {
      method: "DELETE",
    });
    if (res.status === 404) return;
    if (res.status < 200 || res.status >= 300 || res.data?.taskUid === undefined) {
      throw new Error(`Meilisearch delete index failed (${res.status})`);
    }
    await this.waitForTask(res.data.taskUid, { ignoreErrorCodes: ["index_not_found"] });
  }

  async ensureIndex(): Promise<void> {
    await this.configureIndex(this.indexName);
  }

  private async applyUpsert(document: SearchDocument): Promise<void> {
    const encoded = encodeURIComponent(this.indexName);
    const res = await this.requestJson<MeiliTaskResponse>(
      `/indexes/${encoded}/documents?primaryKey=id`,
      {
        method: "POST",
        body: JSON.stringify([document]),
      },
    );
    if (res.status < 200 || res.status >= 300 || res.data?.taskUid === undefined) {
      throw new Error(`Meilisearch upsert failed (${res.status})`);
    }
    await this.waitForTask(res.data.taskUid);
  }

  private async applyRemove(id: string): Promise<void> {
    const encoded = encodeURIComponent(this.indexName);
    const res = await this.requestJson<MeiliTaskResponse>(
      `/indexes/${encoded}/documents/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (res.status === 404) return;
    if (res.status < 200 || res.status >= 300 || res.data?.taskUid === undefined) {
      throw new Error(`Meilisearch remove failed (${res.status})`);
    }
    await this.waitForTask(res.data.taskUid);
  }

  async upsert(document: SearchDocument): Promise<void> {
    if (this.reindexing) {
      this.pendingMutations.set(document.id, document);
      return;
    }
    await this.applyUpsert(document);
  }

  async remove(id: string): Promise<void> {
    if (this.reindexing) {
      this.pendingMutations.set(id, null);
      return;
    }
    await this.applyRemove(id);
  }

  async search(query: string, limit = 20): Promise<string[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const encoded = encodeURIComponent(this.indexName);
    try {
      const res = await this.requestJson<{ hits?: { id?: string }[] }>(
        `/indexes/${encoded}/search`,
        {
          method: "POST",
          body: JSON.stringify({
            q: trimmed,
            limit: Math.max(1, Math.min(100, limit)),
            attributesToRetrieve: ["id"],
          }),
        },
        DEFAULT_SEARCH_TIMEOUT_MS,
      );
      if (res.status < 200 || res.status >= 300 || !Array.isArray(res.data?.hits)) {
        throw new SearchUnavailableError();
      }
      return res.data.hits
        .map((hit) => hit?.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0);
    } catch (error) {
      if (error instanceof SearchUnavailableError) throw error;
      throw new SearchUnavailableError();
    }
  }

  private async uploadDocumentBatches(indexUid: string, docs: readonly SearchDocument[]) {
    const encoded = encodeURIComponent(indexUid);
    for (let i = 0; i < docs.length; i += REINDEX_BATCH_SIZE) {
      const chunk = docs.slice(i, i + REINDEX_BATCH_SIZE);
      const added = await this.requestJson<MeiliTaskResponse>(
        `/indexes/${encoded}/documents?primaryKey=id`,
        {
          method: "POST",
          body: JSON.stringify(chunk),
        },
      );
      if (added.status < 200 || added.status >= 300 || added.data?.taskUid === undefined) {
        throw new MeiliStatusError(
          `Meilisearch batch upsert failed (${added.status})`,
          added.status,
        );
      }
      await this.waitForTask(added.data.taskUid);
    }
  }

  private async reindexInPlace(docs: readonly SearchDocument[]): Promise<void> {
    await this.configureIndex(this.indexName);
    const encoded = encodeURIComponent(this.indexName);
    const cleared = await this.requestJson<MeiliTaskResponse>(`/indexes/${encoded}/documents`, {
      method: "DELETE",
    });
    if (cleared.status < 200 || cleared.status >= 300 || cleared.data?.taskUid === undefined) {
      throw new MeiliStatusError(
        `Meilisearch clear index failed (${cleared.status})`,
        cleared.status,
      );
    }
    await this.waitForTask(cleared.data.taskUid);
    await this.uploadDocumentBatches(this.indexName, docs);
  }

  async reindexAll(
    source: SearchDocument[] | (() => SearchDocument[] | Promise<SearchDocument[]>),
  ): Promise<void> {
    this.current = "warming";
    this.reindexing = true;
    this.pendingMutations.clear();
    const tempIndexName = `${this.indexName}_reindex_${Date.now()}_${randomBytes(4).toString("hex")}`;
    let tempCreated = false;
    try {
      const docs = [...(typeof source === "function" ? await source() : source)];
      // Scoped API keys restricted to the configured index return 403 on sibling temp index / swap;
      // fall back to in-place rebuild only for those steps (never on document upload auth errors).
      let fallbackToInPlace = false;
      tempCreated = true;
      try {
        await this.configureIndex(tempIndexName);
      } catch (error) {
        if (error instanceof MeiliStatusError && error.status === 403) fallbackToInPlace = true;
        else throw error;
      }

      if (!fallbackToInPlace) {
        await this.uploadDocumentBatches(tempIndexName, docs);
        // Ensure live index exists so /swap-indexes succeeds even on a fresh Meilisearch instance.
        await this.createIndexIfMissing(this.indexName);
        const swapped = await this.requestJson<MeiliTaskResponse>("/swap-indexes", {
          method: "POST",
          body: JSON.stringify([{ indexes: [this.indexName, tempIndexName] }]),
        });
        if (swapped.status === 403) {
          fallbackToInPlace = true;
        } else {
          if (
            swapped.status < 200 ||
            swapped.status >= 300 ||
            swapped.data?.taskUid === undefined
          ) {
            throw new MeiliStatusError(
              `Meilisearch swap indexes failed (${swapped.status})`,
              swapped.status,
            );
          }
          await this.waitForTask(swapped.data.taskUid);
        }
      }

      tempCreated = false;
      try {
        await this.deleteIndex(tempIndexName);
      } catch (cleanupError) {
        if (!fallbackToInPlace) {
          console.warn("Failed to delete temporary Meilisearch reindex", cleanupError);
        }
      }
      if (fallbackToInPlace) {
        await this.reindexInPlace(docs);
      }

      // Replay any mutations that arrived while the full snapshot was in flight.
      // Only remove each entry after its replay succeeds and if no newer mutation overwrote it.
      while (this.pendingMutations.size > 0) {
        const batch = [...this.pendingMutations.entries()];
        for (const [id, doc] of batch) {
          if (doc) await this.applyUpsert(doc);
          else await this.applyRemove(id);
          if (this.pendingMutations.get(id) === doc) {
            this.pendingMutations.delete(id);
          }
        }
      }

      this.current = "ready";
    } catch (error) {
      if (tempCreated) {
        try {
          await this.deleteIndex(tempIndexName);
        } catch {}
      }
      this.current = "failed";
      throw error;
    } finally {
      this.reindexing = false;
    }
  }

  status(): SearchStatus {
    return this.current;
  }

  async close(): Promise<void> {}
}

function classifyFetchError(error: unknown): SetupProbeStatus {
  const err = error as { name?: string; code?: string; message?: string };
  if (err?.code === "blocked_host") return "blocked_host";
  if (
    err?.name === "TimeoutError" ||
    err?.name === "AbortError" ||
    /timeout|timed out/i.test(String(err?.message ?? ""))
  ) {
    return "timeout";
  }
  return "unreachable";
}

export async function probeMeilisearch(
  { url, apiKey, indexName = "penria_posts" }: { url: string; apiKey?: string; indexName?: string },
  timeoutMs = 5_000,
  lookup?: DnsLookupFn,
): Promise<{ ok: boolean; status: SetupProbeStatus; latencyMs: number }> {
  const start = performance.now();
  let base: URL;
  try {
    base = normalizeMeilisearchBaseUrl(url);
  } catch {
    return { ok: false, status: "invalid_config", latencyMs: 0 };
  }
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    const healthRes = await requestMeili(buildMeilisearchEndpoint(base, "health"), {
      method: "GET",
      signal,
      lookup,
      headers: buildHeaders(apiKey),
    });
    const healthText = await readCappedText(healthRes, MAX_PROBE_BODY_BYTES);
    if (healthRes.status === 401 || healthRes.status === 403) {
      return { ok: false, status: "auth_failed", latencyMs: Math.round(performance.now() - start) };
    }
    if (!healthRes.ok) {
      return { ok: false, status: "unreachable", latencyMs: Math.round(performance.now() - start) };
    }
    let healthJson: { status?: string } | null = null;
    try {
      healthJson = JSON.parse(healthText) as { status?: string };
    } catch {
      healthJson = null;
    }
    if (healthJson?.status !== "available") {
      return { ok: false, status: "unreachable", latencyMs: Math.round(performance.now() - start) };
    }

    // Verify task-read permissions so search-only keys (which cannot maintain indexes/tasks) fail early.
    const tasksRes = await requestMeili(buildMeilisearchEndpoint(base, "tasks?limit=1"), {
      method: "GET",
      signal,
      lookup,
      headers: buildHeaders(apiKey),
    });
    await readCappedText(tasksRes, MAX_PROBE_BODY_BYTES);
    if (tasksRes.status === 401 || tasksRes.status === 403) {
      return { ok: false, status: "auth_failed", latencyMs: Math.round(performance.now() - start) };
    }
    if (!tasksRes.ok) {
      return { ok: false, status: "unreachable", latencyMs: Math.round(performance.now() - start) };
    }

    const indexRes = await requestMeili(
      buildMeilisearchEndpoint(base, `indexes/${encodeURIComponent(indexName)}`),
      {
        method: "GET",
        signal,
        lookup,
        headers: buildHeaders(apiKey),
      },
    );
    await readCappedText(indexRes, MAX_PROBE_BODY_BYTES);

    if (indexRes.status === 200) {
      return { ok: true, status: "connected", latencyMs: Math.round(performance.now() - start) };
    }
    if (indexRes.status === 401 || indexRes.status === 403) {
      return { ok: false, status: "auth_failed", latencyMs: Math.round(performance.now() - start) };
    }
    if (indexRes.status === 404) {
      // Distinguish open instance (missing index) from auth-required instance when apiKey is omitted.
      if (!apiKey) {
        const listRes = await requestMeili(buildMeilisearchEndpoint(base, "indexes?limit=1"), {
          method: "GET",
          signal,
          lookup,
          headers: buildHeaders(),
        });
        await readCappedText(listRes, MAX_PROBE_BODY_BYTES);
        if (listRes.status === 401 || listRes.status === 403) {
          return {
            ok: false,
            status: "auth_failed",
            latencyMs: Math.round(performance.now() - start),
          };
        }
        if (!listRes.ok) {
          return {
            ok: false,
            status: "unreachable",
            latencyMs: Math.round(performance.now() - start),
          };
        }
      }
      return {
        ok: true,
        status: "reachable_missing_index",
        latencyMs: Math.round(performance.now() - start),
      };
    }

    return { ok: false, status: "unreachable", latencyMs: Math.round(performance.now() - start) };
  } catch (error) {
    return {
      ok: false,
      status: classifyFetchError(error),
      latencyMs: Math.round(performance.now() - start),
    };
  }
}
