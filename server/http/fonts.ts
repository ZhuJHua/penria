import { reuseFontSchema, setManualFontSchema } from "../../shared/schema";
import { noStoreJson, parseJsonBody, withAdmin } from "./access";

export function handleAdminSetManualFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, setManualFontSchema);
    if (!body.ok) return body.response;
    return noStoreJson({
      slot,
      ...(await runtime.fonts.setManual(slot, body.data)),
    });
  });
}

export function handleAdminReuseFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    const body = await parseJsonBody(request, reuseFontSchema);
    if (!body.ok) return body.response;
    return noStoreJson({
      slot,
      ...(await runtime.fonts.reuse(slot, body.data.sourceSlot)),
    });
  });
}

export function handleAdminDeleteFont(request: Request, slot: string): Promise<Response> {
  return withAdmin(request, async ({ runtime }) => {
    return noStoreJson({
      slot,
      ...(await runtime.fonts.remove(slot)),
    });
  });
}
