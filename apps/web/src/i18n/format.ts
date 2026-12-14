export function interpolate(template: string, params: Record<string, string | number>) {
  let out = template;
  for (const [name, value] of Object.entries(params)) {
    out = out.replaceAll(`{${name}}`, () => String(value));
  }
  return out;
}

export function formatIsoDate(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return typeof input === "string" ? input.slice(0, 10) : "";
  return date.toISOString().slice(0, 10);
}
