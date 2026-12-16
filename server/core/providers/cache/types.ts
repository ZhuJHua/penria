export interface SlidingWindowResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface CacheProvider {
  get<T>(key: string): Promise<T | undefined>;
  getAndDelete<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  del(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
  incr(key: string, delta?: number, ttlMs?: number): Promise<number>;
  setIfAbsent<T>(key: string, value: T, ttlMs: number): Promise<boolean>;
  rateLimit(key: string, limit: number, windowMs: number): Promise<boolean>;
  slidingWindowRateLimit(
    key: string,
    limit: number,
    windowMs: number,
    nowMs?: number,
  ): Promise<SlidingWindowResult>;
  close?(): Promise<void>;
}
