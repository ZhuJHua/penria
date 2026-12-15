import type { SetupProbeStatus } from "@penria/schema";
import { SearchUnavailableError } from "../../errors";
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
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid Meilisearch URL");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Invalid Meilisearch base URL");
  }
  if (!parsed.pathname.endsWith("/")) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  return parsed;
}

function buildMeilisearchEndpoint(base: URL, relativePath: string): string {
  return new URL(relativePath.replace(/^\/+/, ""), base).toString();
}

function buildHeaders(apiKey?: string, hasBody = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasBody) headers["Content-Type"] = "application/json";
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return headers;
}

export class MeilisearchProvider implements SearchProvider {
  private readonly baseUrl: string;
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
    this.baseUrl = normalizeMeilisearchBaseUrl(url).toString();
    this.apiKey = apiKey;
    this.indexName = indexName;
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = DEFAULT_SEARCH_TIMEOUT_MS,
  ): Promise<{ status: number; data: T }> {
    const response = await fetch(buildMeilisearchEndpoint(new URL(this.baseUrl), path), {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...buildHeaders(this.apiKey, init.body !== undefined),
        ...(init.headers as Record<string, string> | undefined),
      },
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

  async ensureIndex(): Promise<void> {
    const encoded = encodeURIComponent(this.indexName);
    const created = await this.requestJson<MeiliTaskResponse>("/indexes", {
      method: "POST",
      body: JSON.stringify({ uid: this.indexName, primaryKey: "id" }),
    });
    if (created.status >= 200 && created.status < 300 && created.data?.taskUid !== undefined) {
      await this.waitForTask(created.data.taskUid, {
        ignoreErrorCodes: ["index_already_exists"],
      });
    } else if (created.data?.error?.code !== "index_already_exists" && created.status !== 409) {
      throw new Error(`Meilisearch create index failed (${created.status})`);
    }

    const settings = await this.requestJson<MeiliTaskResponse>(`/indexes/${encoded}/settings`, {
      method: "PATCH",
      body: JSON.stringify({
        searchableAttributes: ["title", "excerpt", "contentText"],
        displayedAttributes: ["id"],
      }),
    });
    if (settings.status < 200 || settings.status >= 300 || settings.data?.taskUid === undefined) {
      throw new Error(`Meilisearch update settings failed (${settings.status})`);
    }
    await this.waitForTask(settings.data.taskUid);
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

  async reindexAll(
    source: SearchDocument[] | (() => SearchDocument[] | Promise<SearchDocument[]>),
  ): Promise<void> {
    this.current = "warming";
    this.reindexing = true;
    this.pendingMutations.clear();
    try {
      await this.ensureIndex();
      const docs = [...(typeof source === "function" ? await source() : source)];
      const encoded = encodeURIComponent(this.indexName);
      const cleared = await this.requestJson<MeiliTaskResponse>(`/indexes/${encoded}/documents`, {
        method: "DELETE",
      });
      if (cleared.status < 200 || cleared.status >= 300 || cleared.data?.taskUid === undefined) {
        throw new Error(`Meilisearch clear documents failed (${cleared.status})`);
      }
      await this.waitForTask(cleared.data.taskUid);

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
          throw new Error(`Meilisearch batch upsert failed (${added.status})`);
        }
        await this.waitForTask(added.data.taskUid);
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
): Promise<{ ok: boolean; status: SetupProbeStatus; latencyMs: number }> {
  const start = performance.now();
  let base: URL;
  try {
    base = normalizeMeilisearchBaseUrl(url);
  } catch {
    return { ok: false, status: "invalid_config", latencyMs: 0 };
  }
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(100, deadline - Date.now());

  try {
    const healthRes = await fetch(buildMeilisearchEndpoint(base, "health"), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(remaining()),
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
    const tasksRes = await fetch(buildMeilisearchEndpoint(base, "tasks?limit=1"), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(remaining()),
      headers: buildHeaders(apiKey),
    });
    await readCappedText(tasksRes, MAX_PROBE_BODY_BYTES);
    if (tasksRes.status === 401 || tasksRes.status === 403) {
      return { ok: false, status: "auth_failed", latencyMs: Math.round(performance.now() - start) };
    }
    if (!tasksRes.ok) {
      return { ok: false, status: "unreachable", latencyMs: Math.round(performance.now() - start) };
    }

    const indexRes = await fetch(
      buildMeilisearchEndpoint(base, `indexes/${encodeURIComponent(indexName)}`),
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(remaining()),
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
        const listRes = await fetch(buildMeilisearchEndpoint(base, "indexes?limit=1"), {
          method: "GET",
          redirect: "error",
          signal: AbortSignal.timeout(remaining()),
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
