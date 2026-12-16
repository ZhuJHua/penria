import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { SetupProbeStatus } from "../../../../shared/schema";
import { createSafeLookup, type DnsLookupFn, safeSetupHost } from "../../setup/ssrf";
import type { CacheProvider, SlidingWindowResult } from "./types";

const DEFAULT_KEY_PREFIX = "penria:";

// Atomic GET + DEL compatible with all Redis and Valkey versions.
const GET_AND_DELETE_LUA = `
local v = redis.call('GET', KEYS[1])
if v then
  redis.call('DEL', KEYS[1])
end
return v
`;

// Atomic INCRBY + conditional PEXPIRE so counters never leak without an expiration.
const INCR_WITH_TTL_LUA = `
local v = redis.call('INCRBY', KEYS[1], tonumber(ARGV[1]))
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
end
return v
`;

// Atomic rolling sliding-window rate limit using a Redis sorted set.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local windowStart = now - window
redis.call('ZREMRANGEBYSCORE', key, '-inf', windowStart)
local current = redis.call('ZCARD', key)
if current >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestTs = oldest[2] and tonumber(oldest[2]) or now
  local retryMs = math.max(1, oldestTs + window - now)
  return {0, math.ceil(retryMs / 1000)}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0}
`;

function normalizeKeyPrefix(prefix?: string): string {
  const raw = prefix?.trim();
  if (!raw) return DEFAULT_KEY_PREFIX;
  return raw.endsWith(":") ? raw : `${raw}:`;
}

function escapeRedisGlob(value: string): string {
  return value.replace(/[\\*?[\]]/g, "\\$&");
}

function classifyRedisError(error: unknown): SetupProbeStatus {
  const err = error as { code?: string; name?: string; message?: string };
  const msg = String(err?.message ?? "");
  const code = String(err?.code ?? "");
  if (code === "blocked_host") return "blocked_host";
  if (code === "invalid_config" || error instanceof TypeError || error instanceof URIError)
    return "invalid_config";
  if (
    err?.name === "AbortError" ||
    code === "ETIMEDOUT" ||
    /timeout|timed out|ETIMEDOUT/i.test(msg)
  ) {
    return "timeout";
  }
  if (/WRONGPASS|NOAUTH|NOPERM|ERR AUTH|invalid password|ACL|authentication/i.test(msg)) {
    return "auth_failed";
  }
  return "unreachable";
}

function redisSocket(url: string, lookup?: DnsLookupFn) {
  const { hostname, protocol } = new URL(url);
  const host = safeSetupHost(hostname);
  return {
    lookup: createSafeLookup(lookup),
    ...(protocol === "rediss:" && !isIP(host) ? { servername: host } : {}),
  };
}

export async function createRedisCacheProvider(
  url: string,
  options: { connectTimeoutMs?: number; keyPrefix?: string } = {},
): Promise<CacheProvider> {
  const connectTimeoutMs = options.connectTimeoutMs ?? 5_000;
  const keyPrefix = normalizeKeyPrefix(options.keyPrefix);
  const prefixKey = (key: string): string => `${keyPrefix}${key}`;
  const { createClient } = await import("redis");
  let connectedOnce = false;

  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      ...redisSocket(url),
      connectTimeout: connectTimeoutMs,
      // Fail fast on initial boot; allow bounded reconnects only after initial connect succeeds.
      reconnectStrategy: (retries) => (connectedOnce ? Math.min(retries * 200, 3_000) : false),
    },
  });
  client.on("error", (error) => {
    if (connectedOnce) console.error("Redis client error", error);
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        client.destroy();
        reject(new Error(`Redis initial connect timed out after ${connectTimeoutMs}ms`));
      }, connectTimeoutMs);
    });
    await Promise.race([client.connect(), timeoutPromise]);
    connectedOnce = true;
  } catch (error) {
    try {
      client.destroy();
    } catch {}
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const incr = async (key: string, delta = 1, ttlMs?: number): Promise<number> => {
    const fullKey = prefixKey(key);
    if (ttlMs === undefined || !Number.isFinite(ttlMs)) {
      return Number(await client.incrBy(fullKey, delta));
    }
    const res = await client.eval(INCR_WITH_TTL_LUA, {
      keys: [fullKey],
      arguments: [String(delta), String(Math.max(1, Math.trunc(ttlMs)))],
    });
    return Number(res);
  };

  return {
    async get<T>(key: string): Promise<T | undefined> {
      const raw = await client.get(prefixKey(key));
      if (raw === null) return undefined;
      return JSON.parse(raw) as T;
    },
    async getAndDelete<T>(key: string): Promise<T | undefined> {
      const raw = (await client.eval(GET_AND_DELETE_LUA, {
        keys: [prefixKey(key)],
        arguments: [],
      })) as string | null;
      if (raw === null) return undefined;
      return JSON.parse(raw) as T;
    },
    async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
      const encoded = JSON.stringify(value);
      if (ttlMs !== undefined && Number.isFinite(ttlMs)) {
        await client.set(prefixKey(key), encoded, { PX: Math.max(1, Math.trunc(ttlMs)) });
      } else {
        await client.set(prefixKey(key), encoded);
      }
    },
    async del(key: string): Promise<void> {
      await client.del(prefixKey(key));
    },
    async deleteByPrefix(prefix: string): Promise<void> {
      const match = `${escapeRedisGlob(prefixKey(prefix))}*`;
      for await (const keys of client.scanIterator({ MATCH: match, COUNT: 200 })) {
        if (keys.length > 0) await client.del(keys);
      }
    },
    incr,
    async setIfAbsent<T>(key: string, value: T, ttlMs: number): Promise<boolean> {
      const res = await client.set(prefixKey(key), JSON.stringify(value), {
        NX: true,
        PX: Math.max(1, Math.trunc(ttlMs)),
      });
      return res === "OK";
    },
    async rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
      const current = await incr(`rate:${key}`, 1, windowMs);
      return current <= limit;
    },
    async slidingWindowRateLimit(
      key: string,
      limit: number,
      windowMs: number,
      nowMs = Date.now(),
    ): Promise<SlidingWindowResult> {
      const member = `${nowMs}:${randomBytes(6).toString("hex")}`;
      const res = (await client.eval(SLIDING_WINDOW_LUA, {
        keys: [prefixKey(key)],
        arguments: [
          String(Math.trunc(nowMs)),
          String(Math.max(1, Math.trunc(windowMs))),
          String(limit),
          member,
        ],
      })) as [number | string, number | string];
      return {
        allowed: Number(res[0]) === 1,
        retryAfterSeconds: Number(res[1] ?? 0),
      };
    },
    async close(): Promise<void> {
      if (!client.isOpen) return;
      if (client.isReady) {
        try {
          await client.close();
          return;
        } catch {}
      }
      client.destroy();
    },
  };
}

export async function probeRedis(
  url: string,
  timeoutMs = 5_000,
  lookup?: DnsLookupFn,
): Promise<{ ok: boolean; status: SetupProbeStatus; latencyMs: number }> {
  const start = performance.now();
  const { createClient } = await import("redis");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dispose: (() => void) | undefined;
  try {
    const client = createClient({
      url,
      disableOfflineQueue: true,
      socket: {
        ...redisSocket(url, lookup),
        connectTimeout: timeoutMs,
        reconnectStrategy: false,
      },
    });
    client.on("error", () => {});

    dispose = () => {
      if (client.isOpen) client.destroy();
    };
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new DOMException("Redis probe timed out", "AbortError"));
      }, timeoutMs);
    });
    await Promise.race([
      (async () => {
        await client.connect();
        await client.ping();
      })(),
      timeoutPromise,
    ]);
    return {
      ok: true,
      status: "connected",
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (error) {
    return {
      ok: false,
      status: classifyRedisError(error),
      latencyMs: Math.round(performance.now() - start),
    };
  } finally {
    if (timer) clearTimeout(timer);
    dispose?.();
  }
}
