export function setSsrResponseHeaders(headers: Record<string, string>): void {
  if (!import.meta.server) return;
  const event = useRequestEvent();
  if (!event) return;
  for (const [key, value] of Object.entries(headers)) {
    event.res.headers.set(key, value);
  }
}
