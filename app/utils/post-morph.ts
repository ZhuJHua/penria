import { shallowRef } from "vue";

interface RouteLike {
  path: string;
  params: Record<string, unknown>;
}

/** Slug of the post whose title is shared by both sides of the current page transition. */
export const morphingPostSlug = shallowRef<string | null>(null);

function postSlug(route: RouteLike): string | null {
  return route.path.startsWith("/posts/") ? String(route.params.slug) : null;
}

/** Only list <-> post navigations share a title; post -> post has nothing to morph. */
export function resolveMorphingPostSlug(to: RouteLike, from: RouteLike): string | null {
  const toSlug = postSlug(to);
  const fromSlug = postSlug(from);
  return toSlug && fromSlug ? null : (toSlug ?? fromSlug);
}
