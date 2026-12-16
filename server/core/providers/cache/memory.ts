import type { CacheProvider, SlidingWindowResult } from "./types";

export class MemoryCacheProvider implements CacheProvider {
  private readonly entries = new Map<string, { value: unknown; expires: number }>();
  constructor(private readonly capacity = 1024) {}

  private getSync<T>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= Date.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value as T;
  }

  private setSync<T>(key: string, value: T, ttlMs = Infinity): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + ttlMs });
    if (this.entries.size > this.capacity) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }

  async get<T>(key: string): Promise<T | undefined> {
    return this.getSync<T>(key);
  }

  async getAndDelete<T>(key: string): Promise<T | undefined> {
    const value = this.getSync<T>(key);
    this.entries.delete(key);
    return value;
  }

  async set<T>(key: string, value: T, ttlMs = Infinity): Promise<void> {
    this.setSync(key, value, ttlMs);
  }

  async del(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }

  async incr(key: string, delta = 1, ttlMs = Infinity): Promise<number> {
    const current = this.getSync<number>(key);
    if (current === undefined) {
      this.setSync(key, delta, ttlMs);
      return delta;
    }
    const value = current + delta;
    this.entries.get(key)!.value = value;
    return value;
  }

  async setIfAbsent<T>(key: string, value: T, ttlMs: number): Promise<boolean> {
    if (this.getSync(key) !== undefined) return false;
    this.setSync(key, value, ttlMs);
    return true;
  }

  async rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
    return (await this.incr(`rate:${key}`, 1, windowMs)) <= limit;
  }

  async slidingWindowRateLimit(
    key: string,
    limit: number,
    windowMs: number,
    nowMs = Date.now(),
  ): Promise<SlidingWindowResult> {
    const windowStart = nowMs - windowMs;
    const timestamps = (this.getSync<number[]>(key) ?? []).filter((ts) => ts > windowStart);
    if (timestamps.length >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((timestamps[0]! + windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    timestamps.push(nowMs);
    this.setSync(key, timestamps, windowMs);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
