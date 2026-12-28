/** In-process cache for hot public reads. Entries live until a write calls `clear()`. */
export function createReadCache() {
  const entries = new Map<string, Promise<unknown>>();
  return {
    getOrLoad<T>(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit) return hit as Promise<T>;
      const value = load();
      entries.set(key, value);
      value.catch(() => {
        if (entries.get(key) === value) entries.delete(key);
      });
      return value;
    },
    clear: () => entries.clear(),
  };
}
export type ReadCache = ReturnType<typeof createReadCache>;
