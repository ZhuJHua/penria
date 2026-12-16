// Tracks objects already validated by a specific schema at the HTTP boundary so services
// skip redundant re-parsing (notably Tiptap documents) while direct service callers still validate.
const parsedBySchema = new WeakMap<object, WeakSet<object>>();

export function markSchemaParsed<T>(schema: object, value: T): T {
  if (value !== null && typeof value === "object") {
    let seen = parsedBySchema.get(schema);
    if (!seen) {
      seen = new WeakSet();
      parsedBySchema.set(schema, seen);
    }
    seen.add(value);
  }
  return value;
}

export function parseSchemaOnce<T>(schema: { parse(input: unknown): T }, input: unknown): T {
  if (input !== null && typeof input === "object" && parsedBySchema.get(schema)?.has(input)) {
    return input as T;
  }
  return schema.parse(input);
}
