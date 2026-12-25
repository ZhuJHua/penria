import { resolveDocumentZone } from "#shared/lib/site";

export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.server || useNuxtApp().isHydrating || !from.matched.length) return;
  if (resolveDocumentZone(to.path) !== resolveDocumentZone(from.path)) {
    return navigateTo(to.fullPath, { external: true });
  }
});
